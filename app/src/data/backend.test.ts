import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { connect, fetchDevices, fetchPosts } from './backend.ts';

before(async () => {
  Object.defineProperty(globalThis, 'window', { configurable: true, value: {} });
  mockIPC(cmd => {
    assert.equal(cmd, 'backend_info');
    return { status: 'ready', port: 1234, token: '' };
  });
  await connect();
});
after(() => {
  clearMocks();
  Reflect.deleteProperty(globalThis, 'window');
});

const raw = { id: 'first', source: 'linkedin', author: '', text: 'x'.repeat(221), url: null,
  seen_at: '2026-12-18T12:00:00Z', media: [], classification: null };

test('posts follow the server cursor and map raw classifications', async (t) => {
  const item = { ...raw, classification: { category: 'event', summary: 'Workshop', priority: 9, tags: [], corrected: true, taste: 2 } };
  const next = { ...item, id: 'second', classification: { ...item.classification, priority: -1 } };
  const pages = [
    { items: [raw, item], next_cursor: 'page+/=' }, { items: [next], next_cursor: null },
  ];
  const paths: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    const request = new URL(url);
    paths.push(request.pathname + request.search);
    assert.ok(pages.length, 'unexpected extra page');
    return Response.json(pages.shift());
  });
  const [fallback, first, second] = await fetchPosts();
  assert.deepEqual(paths, ['/admin/posts?limit=200', '/admin/posts?limit=200&cursor=page%2B%2F%3D']);
  assert.equal(fallback.author, 'Unknown author');
  assert.equal(fallback.summary, 'x'.repeat(220) + '…');
  assert.equal(first.priority, 5);
  assert.equal(second.priority, 1);
  assert.equal(first.classifier?.corrected, true);
  assert.equal(first.classifier?.taste, 2);
});

test('the newest 2000 posts do not trigger an eleventh page', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => {
    assert.ok(fetch.mock.callCount() <= 10, 'requested too many pages');
    return Response.json({ items: Array(200).fill(raw), next_cursor: 'more' });
  });
  assert.equal((await fetchPosts()).length, 2000);
  assert.equal(fetch.mock.callCount(), 10);
});

test('devices distinguish online, exactly two minutes old, and never seen', async (t) => {
  t.mock.method(Date, 'now', () => Date.parse('2026-12-18T12:00:00Z'));
  const devices = ['2026-12-18T11:58:01Z', '2026-12-18T11:58:00Z', null].map((last_seen_at, id) =>
    ({ id, browser: 'Example', profile_label: 'Test', paired_at: '2026-12-01T12:00:00Z', last_seen_at }));
  t.mock.method(globalThis, 'fetch', async () => Response.json(devices));
  const rows = await fetchDevices();
  assert.deepEqual(rows.map(d => d.online), [true, false, false]);
  assert.equal(rows[2].lastSeen, 'never');
});

test('failed requests keep the status and use a backend detail when available', async (t) => {
  const replies = [Response.json({ detail: 'Temporarily busy' }, { status: 503 }), new Response('busy', { status: 503 })];
  t.mock.method(globalThis, 'fetch', async () => replies.shift());
  await assert.rejects(fetchPosts, { message: 'Temporarily busy', status: 503 });
  await assert.rejects(fetchPosts, { message: 'HTTP 503', status: 503 });
});
