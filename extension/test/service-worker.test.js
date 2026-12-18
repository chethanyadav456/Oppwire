import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { resetIndexedDb } from './helpers.js';
import { enqueue, queuedCount } from '../lib/queue.js';

const listeners = { installed: [], startup: [], message: [], alarm: [], changed: [], tabRemoved: [] };
const badge = { texts: [], colors: [] };
const alarms = new Map();
const data = {};
const fetchCalls = [];

function resetChromeData() {
  for (const k of Object.keys(data)) delete data[k];
  alarms.clear();
  badge.texts.length = 0;
  badge.colors.length = 0;
  fetchCalls.length = 0;
}

function installMockChrome() {
  globalThis.chrome = {
    runtime: {
      id: 'ext-id',
      onInstalled: { addListener: (fn) => listeners.installed.push(fn) },
      onStartup: { addListener: (fn) => listeners.startup.push(fn) },
      onMessage: { addListener: (fn) => listeners.message.push(fn) },
    },
    alarms: {
      onAlarm: { addListener: (fn) => listeners.alarm.push(fn) },
      async get(name) { return alarms.has(name) ? { name, ...alarms.get(name) } : undefined; },
      async create(name, info) { alarms.set(name, { ...info }); },
      async clear(name) { alarms.delete(name); return true; },
    },
    storage: {
      onChanged: { addListener: (fn) => listeners.changed.push(fn) },
      local: {
        async get(key) {
          if (typeof key === 'string') return key in data ? { [key]: structuredClone(data[key]) } : {};
          if (Array.isArray(key)) {
            const out = {};
            for (const k of key) if (k in data) out[k] = structuredClone(data[k]);
            return out;
          }
          return structuredClone(data);
        },
        async set(obj) {
          const changes = {};
          for (const [k, v] of Object.entries(obj)) {
            changes[k] = { oldValue: structuredClone(data[k]), newValue: structuredClone(v) };
            data[k] = structuredClone(v);
          }
          for (const fn of listeners.changed) fn(changes, 'local');
        },
        async remove(key) {
          const keys = Array.isArray(key) ? key : [key];
          const changes = {};
          for (const k of keys) { changes[k] = { oldValue: structuredClone(data[k]) }; delete data[k]; }
          for (const fn of listeners.changed) fn(changes, 'local');
        },
      },
    },
    tabs: {
      onRemoved: { addListener: (fn) => listeners.tabRemoved.push(fn) },
      query: async () => [],
    },
    action: {
      setBadgeText: async (arg) => { badge.texts.push({ ...arg }); },
      setBadgeBackgroundColor: async (arg) => { badge.colors.push({ ...arg }); },
    },
    windows: { get: async () => null, getAll: async () => [] },
  };
}

const origNavigatorDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
const origFetch = globalThis.fetch;

before(async () => {
  installMockChrome();
  Object.defineProperty(globalThis, 'navigator', {
    value: { locks: { request: async (_name, _opts, fn) => (typeof _opts === 'function' ? _opts({}) : fn({})) } },
    configurable: true,
    writable: true,
  });
  globalThis.fetch = async (url, init) => {
    fetchCalls.push({ url: String(url), init });
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  await import('../background/service-worker.js');
  await new Promise((r) => setTimeout(r, 0));
});

after(() => {
  if (origNavigatorDesc) Object.defineProperty(globalThis, 'navigator', origNavigatorDesc);
  else delete globalThis.navigator;
  globalThis.fetch = origFetch;
  delete globalThis.chrome;
});

beforeEach(async () => {
  resetChromeData();
  await resetIndexedDb();
  globalThis.fetch = async (url, init) => {
    fetchCalls.push({ url: String(url), init });
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
});

async function dispatch(msg, sender = { id: 'ext-id', tab: { id: 1, url: 'https://x.com/home' } }) {
  const listener = listeners.message[0];
  let syncReturn;
  const response = await new Promise((resolve) => {
    syncReturn = listener(msg, sender, resolve);
  });
  return { syncReturn, response };
}

async function waitTick() {
  await new Promise((r) => setTimeout(r, 0));
}

test('updateBadge: unpaired with 0 queued shows ! and red', async () => {
  // no token, no posts
  badge.texts.length = 0;
  badge.colors.length = 0;
  const { response } = await dispatch({ type: 'refresh' });
  await waitTick();
  assert.deepEqual(response, { ok: true });
  assert.equal(badge.colors.at(-1).color, '#d93025');
  assert.equal(badge.texts.at(-1).text, '!');
});

test('updateBadge: paired but authFailed with 0 queued shows ! and red', async () => {
  data.token = 'tok';
  data.status = { backend: 'ok', authFailed: true, failures: 0, backoffUntil: 0, lastError: null, lastFlushAt: null };
  badge.texts.length = 0;
  badge.colors.length = 0;
  const { response } = await dispatch({ type: 'refresh' });
  await waitTick();
  assert.deepEqual(response, { ok: true });
  assert.equal(badge.colors.at(-1).color, '#d93025');
  assert.equal(badge.texts.at(-1).text, '!');
});

test('updateBadge: paired and healthy with 3 queued shows count and green', async () => {
  data.token = 'tok';
  data.status = { backend: 'ok', authFailed: false, failures: 0, backoffUntil: 0, lastError: null, lastFlushAt: null };
  await enqueue([
    { source: 'x', native_id: 'p1', text: 't1', extractor_version: '1' },
    { source: 'x', native_id: 'p2', text: 't2', extractor_version: '1' },
    { source: 'x', native_id: 'p3', text: 't3', extractor_version: '1' },
  ]);
  assert.equal(await queuedCount(), 3);
  badge.texts.length = 0;
  badge.colors.length = 0;
  const { response } = await dispatch({ type: 'refresh' });
  await waitTick();
  assert.deepEqual(response, { ok: true });
  assert.equal(badge.colors.at(-1).color, '#188038');
  assert.equal(badge.texts.at(-1).text, '3');
});

test('updateBadge: paired and healthy with 1005 queued shows 999+ and green', async () => {
  data.token = 'tok';
  data.status = { backend: 'ok', authFailed: false, failures: 0, backoffUntil: 0, lastError: null, lastFlushAt: null };
  const posts = Array.from({ length: 1005 }, (_, i) => ({ source: 'x', native_id: String(i + 1), text: `t${i + 1}`, extractor_version: '1' }));
  // enqueue in chunks to avoid huge single transaction pressure but still fine
  await enqueue(posts.slice(0, 500));
  await enqueue(posts.slice(500));
  assert.equal(await queuedCount(), 1005);
  badge.texts.length = 0;
  badge.colors.length = 0;
  const { response } = await dispatch({ type: 'refresh' });
  await waitTick();
  assert.deepEqual(response, { ok: true });
  assert.equal(badge.colors.at(-1).color, '#188038');
  assert.equal(badge.texts.at(-1).text, '999+');
});

test('posts message: foreign sender is ignored synchronously and does not enqueue', async () => {
  const listener = listeners.message[0];
  let respondCalled = false;
  const ret = listener(
    { type: 'posts', posts: [{ source: 'x', native_id: '1', text: 'x', extractor_version: '1' }] },
    { id: 'other-extension', tab: { id: 1 } },
    () => { respondCalled = true; },
  );
  assert.equal(ret, false);
  await waitTick();
  assert.equal(respondCalled, false);
  assert.equal(await queuedCount(), 0);
});

test('posts message: filters invalid posts and caps valid posts at 200', async () => {
  const posts = [];
  for (let i = 0; i < 205; i++) posts.push({ source: 'x', native_id: `ok-${i}`, text: `t${i}`, extractor_version: '1' });
  posts.push({ source: 'facebook', native_id: 'bad-source', text: 'no', extractor_version: '1' });
  posts.push({ source: 'x', native_id: 123, text: 'bad id', extractor_version: '1' });
  posts.push({ source: 'linkedin', text: 'missing id', extractor_version: '1' });

  const { syncReturn, response } = await dispatch({ type: 'posts', posts }, { id: 'ext-id', tab: { id: 99, url: 'https://x.com/home' } });
  assert.equal(syncReturn, true);
  assert.deepEqual(response, { ok: true, added: 200, collected: null });
  assert.equal(await queuedCount(), 200);
});

test('refresh, flush-now, auto-hello handlers respond without real network', async () => {
  // refresh
  const r1 = await dispatch({ type: 'refresh' });
  assert.deepEqual(r1.response, { ok: true });

  // flush-now (unpaired, empty queue => flush returns {sent:0, reason:'unpaired'})
  const r2 = await dispatch({ type: 'flush-now' });
  assert.equal(r2.response.reason, 'unpaired');
  assert.equal(r2.response.sent, 0);

  // flush-now with token and empty queue will ping
  data.token = 'tok';
  data.status = { backend: 'ok', authFailed: false, failures: 0, backoffUntil: 0, lastError: null, lastFlushAt: null };
  const r3 = await dispatch({ type: 'flush-now' });
  assert.equal(r3.response.reason, 'ok');
  assert.equal(r3.response.sent, 0);

  // auto-hello with no active run
  const r4 = await dispatch({ type: 'auto-hello' }, { id: 'ext-id', tab: { id: 5, url: 'https://x.com/home' } });
  assert.deepEqual(r4.response, { active: false });

  // ensure our fetch mock was the only network path and was called (refresh/checkHealth and flush ping)
  assert.ok(fetchCalls.length >= 1);
  assert.ok(fetchCalls.every((c) => c.url.startsWith('http://127.0.0.1:')));
});