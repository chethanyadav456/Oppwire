import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, mock, test } from 'node:test';
import { installChrome, jsonRes, mkPost, resetIndexedDb } from './helpers.js';

const { enqueue, flush, queuedCount, backoffDelay } = await import('../lib/queue.js');
const { getStatus, setToken, setSettings } = await import('../lib/settings.js');
const { openDb, req } = await import('../lib/idb.js');

let data;
beforeEach(async () => { data = installChrome(); await resetIndexedDb(); });
afterEach(() => mock.timers.reset());

const paired = () => setToken('dev-token');
const seenCount = async () => { const db = await openDb(); const n = await req(db.transaction('seen').objectStore('seen').count()); db.close(); return n; };

/** fetch stub that records calls and answers from a script of responses/errors. */
function fakeFetch(...script) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init, body: init?.body ? JSON.parse(init.body) : null });
    const next = script.length > 1 ? script.shift() : script[0];
    if (next instanceof Error) throw next;
    return typeof next === 'function' ? next(calls.at(-1)) : next.clone();
  };
  fn.calls = calls;
  return fn;
}

describe('enqueue', () => {
  test('dedupes against the seen store, including within one call', async () => {
    assert.equal(await enqueue([mkPost(1), mkPost(1), mkPost(2)]), 2);
    assert.equal(await enqueue([mkPost(1), mkPost(3)]), 1);
    assert.equal(await queuedCount(), 3);
  });

  test('bumping extractor_version lets a post through again (reprocessing)', async () => {
    await enqueue([mkPost(1)]);
    assert.equal(await enqueue([mkPost(1, { extractor_version: '2' })]), 1);
  });

  test('a post that turns out to have video is sent again, once', async () => {
    await enqueue([mkPost(1)]);
    const video = mkPost(1, { media: [{ type: 'video', url: 'https://x.com/v' }] });
    assert.equal(await enqueue([video]), 1);
    assert.equal(await enqueue([video, mkPost(1)]), 0);
  });

  test('seen store is capped, evicting the oldest in chunks', async () => {
    mock.timers.enable({ apis: ['Date'], now: 1000 });
    for (let i = 0; i < 30; i++) { mock.timers.tick(1); await enqueue([mkPost(i)], { seenCap: 20, queueCap: 1000 }); }
    const n = await seenCount();
    assert.ok(n <= 21 && n >= 20, `seen=${n}`); // cap 20, slack ceil(20*.05)=1
    // the oldest was evicted, so it is admitted again; a recent one is still blocked
    assert.equal(await enqueue([mkPost(0)], { seenCap: 20, queueCap: 1000 }), 1);
    assert.equal(await enqueue([mkPost(29)], { seenCap: 20, queueCap: 1000 }), 0);
  });

  test('queue is capped, dropping the oldest', async () => {
    await enqueue(Array.from({ length: 12 }, (_, i) => mkPost(i)), { queueCap: 10 });
    assert.equal(await queuedCount(), 10);
  });
});

describe('flush', () => {
  test('does nothing when unpaired', async () => {
    await enqueue([mkPost(1)]);
    const f = fakeFetch(jsonRes(200));
    assert.deepEqual(await flush({ fetchImpl: f }), { sent: 0, reason: 'unpaired' });
    assert.equal(f.calls.length, 0);
    assert.equal(await queuedCount(), 1);
  });

  test('sends with bearer token to the configured port, in batches of 200, then clears the queue', async () => {
    await paired();
    await setSettings({ port: 50000 });
    await enqueue(Array.from({ length: 450 }, (_, i) => mkPost(i)));
    const f = fakeFetch(jsonRes(200, { accepted: 1, duplicates: 0 }));
    const r = await flush({ fetchImpl: f });
    assert.equal(r.sent, 450);
    assert.deepEqual(f.calls.slice(0, 3).map((c) => c.body.posts.length), [200, 200, 50]);
    assert.equal(f.calls[0].url, 'http://127.0.0.1:50000/ingest');
    assert.equal(f.calls[0].init.headers.authorization, 'Bearer dev-token');
    assert.match(f.calls[0].init.headers['x-oppwire-instance'], /^[\w-]{16,}$/);
    assert.equal(await queuedCount(), 0);
    const st = await getStatus();
    assert.equal(st.backend, 'ok');
    assert.equal(st.failures, 0);
  });

  test('network failure keeps the queue and sets exponential backoff capped at 15 minutes', async () => {
    mock.timers.enable({ apis: ['Date'], now: 0 });
    await paired();
    await enqueue([mkPost(1)]);
    const f = fakeFetch(new TypeError('fetch failed'));
    const waits = [];
    for (let i = 0; i < 8; i++) {
      await flush({ fetchImpl: f, force: true });
      const st = await getStatus();
      assert.equal(st.backend, 'down');
      waits.push(st.backoffUntil - Date.now());
    }
    assert.deepEqual(waits, [30, 60, 120, 240, 480, 900, 900, 900].map((s) => s * 1000));
    assert.equal(await queuedCount(), 1);
  });

  test('respects the backoff window, retries after it, and resets on success', async () => {
    mock.timers.enable({ apis: ['Date'], now: 0 });
    await paired();
    await enqueue([mkPost(1)]);
    const down = fakeFetch(new TypeError('fetch failed'));
    await flush({ fetchImpl: down });
    assert.equal(down.calls.length, 1);

    mock.timers.tick(29_000);
    assert.equal((await flush({ fetchImpl: down })).reason, 'backoff');
    assert.equal(down.calls.length, 1, 'no request during backoff');

    mock.timers.tick(1_500);
    const up = fakeFetch(jsonRes(200, { accepted: 1, duplicates: 0 }));
    assert.equal((await flush({ fetchImpl: up })).sent, 1);
    const st = await getStatus();
    assert.deepEqual([st.failures, st.backoffUntil, st.backend, st.lastError], [0, 0, 'ok', null]);
    assert.equal(await queuedCount(), 0);
  });

  test('5xx counts as a failure and keeps the queue', async () => {
    await paired();
    await enqueue([mkPost(1)]);
    await flush({ fetchImpl: fakeFetch(jsonRes(503)) });
    const st = await getStatus();
    assert.equal(st.backend, 'error');
    assert.equal(st.failures, 1);
    assert.equal(await queuedCount(), 1);
  });

  test('401 marks auth failed, keeps the queue, and does not back off', async () => {
    await paired();
    await enqueue([mkPost(1)]);
    assert.equal((await flush({ fetchImpl: fakeFetch(jsonRes(401)) })).reason, 'auth');
    const st = await getStatus();
    assert.equal(st.authFailed, true);
    assert.equal(st.backoffUntil, 0);
    assert.equal(await queuedCount(), 1);
  });

  test('422 isolates the bad post so it cannot block the queue', async () => {
    await paired();
    await enqueue([mkPost(1), mkPost(2, { text: 'BAD' }), mkPost(3)]);
    const f = fakeFetch((c) => (c.body?.posts?.some((p) => p.text === "BAD") ? jsonRes(422) : jsonRes(200, { accepted: 1, duplicates: 0 })));
    const r = await flush({ fetchImpl: f });
    assert.deepEqual([r.sent, r.dropped, await queuedCount()], [2, 1, 0]);
  });

  test('idle queue pings /ping so status still updates', async () => {
    await paired();
    const f = fakeFetch(new TypeError('refused'));
    await flush({ fetchImpl: f });
    assert.equal(f.calls[0].url.endsWith('/ping'), true);
    assert.equal((await getStatus()).backend, 'down');
  });

  test('a successful flush clears a previous authFailed flag', async () => {
    await paired();
    data.status = { authFailed: true };
    await flush({ fetchImpl: fakeFetch(jsonRes(200)) });
    assert.equal((await getStatus()).authFailed, false);
  });

  test('422 batch followed by 401 during single-item isolation marks auth failed', async () => {
    await paired();
    await enqueue([mkPost(1), mkPost(2)]);
    let calls = 0;
    const fetchImpl = async (url) => {
      if (url.endsWith('/ping')) return jsonRes(200);
      calls++;
      if (calls === 1) return jsonRes(422); // batch fails with 422
      return jsonRes(401); // single item retry returns 401
    };
    const res = await flush({ fetchImpl });
    assert.equal(res.reason, 'auth');
    assert.equal((await getStatus()).authFailed, true);
  });

  test('a 401 for a token that was replaced meanwhile does not mark the new pairing rejected', async () => {
    await paired();
    await enqueue([mkPost(1), mkPost(2)]);
    let calls = 0;
    const fetchImpl = async () => {
      calls++;
      if (calls === 1) return jsonRes(422);
      await setToken('new-token'); // the user re-paired while the old request was in flight
      return jsonRes(401);
    };
    const res = await flush({ fetchImpl });
    assert.equal(res.reason, 'auth');
    assert.notEqual((await getStatus()).authFailed, true);
  });
});

test('backoffDelay formula', () => {
  assert.deepEqual([1, 2, 3, 6, 7, 50].map(backoffDelay), [30e3, 60e3, 120e3, 900e3, 900e3, 900e3]);
});
