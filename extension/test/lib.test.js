import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { installChrome, resetIndexedDb } from './helpers.js';
import { checkHealth } from '../lib/api.js';
import { pair, unpair, browserName } from '../lib/pairing.js';
import { dev, trace } from '../lib/log.js';

let chromeData;

beforeEach(async () => {
  chromeData = installChrome();
  await resetIndexedDb();
  await chrome.storage.local.set({
    status: { backend: 'unknown', failures: 0, backoffUntil: 0, lastError: null, lastFlushAt: null, authFailed: false },
  });
});

function stubNavigator(t, value) {
  const origDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { value, configurable: true, writable: true });
  t.after(() => {
    if (origDesc) Object.defineProperty(globalThis, 'navigator', origDesc);
    else delete globalThis.navigator;
  });
}

function stubConsoleDebug(t) {
  const calls = [];
  const orig = console.debug;
  console.debug = (...args) => calls.push(args);
  t.after(() => { console.debug = orig; });
  return calls;
}

test('checkHealth: on ok, returns {ok:true} and stores backend ok', async () => {
  const result = await checkHealth(async () => new Response(null, { status: 200, statusText: 'OK' }));
  assert.deepEqual(result, { ok: true });
  assert.equal(chromeData.status.backend, 'ok');
});

test('checkHealth: on 503, returns error and stores backend error', async () => {
  const result = await checkHealth(async () => new Response(null, { status: 503, statusText: 'Service Unavailable' }));
  assert.deepEqual(result, { ok: false, error: 'HTTP 503' });
  assert.equal(chromeData.status.backend, 'error');
});

test('checkHealth: on rejection, returns error and stores backend down', async () => {
  const result = await checkHealth(async () => { throw new Error('Network error'); });
  assert.deepEqual(result, { ok: false, error: 'Network error' });
  assert.equal(chromeData.status.backend, 'down');
});

test('pair: trims code and sends expected body', async (t) => {
  stubNavigator(t, { userAgentData: { brands: [{ brand: 'Google Chrome' }] }, userAgent: 'Chrome/120', locks: { request: async (_n, fn) => fn() } });
  await chrome.storage.local.set({ instanceId: 'a1b2c3d4-5678-90ab-cdef-111213141516' });
  let seen;
  const fetchMock = async (url, init) => {
    seen = { url, init, body: JSON.parse(init.body) };
    return new Response(JSON.stringify({ token: 'tok-1' }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  await pair('  ABC123  ', '  Work  ', fetchMock);
  assert.equal(seen.url, 'http://127.0.0.1:47821/pair');
  assert.equal(seen.init.method, 'POST');
  assert.equal(seen.body.code, 'ABC123');
  assert.equal(seen.body.extension_instance_id, 'a1b2c3d4-5678-90ab-cdef-111213141516');
  assert.equal(seen.body.browser, 'Chrome');
  assert.equal(seen.body.profile_label, 'Work');
  assert.equal(chromeData.token, 'tok-1');
  assert.equal(chromeData.status.authFailed, false);
  assert.equal(chromeData.status.failures, 0);
  assert.equal(chromeData.status.backoffUntil, 0);
  assert.equal(chromeData.status.lastError, null);
});

test('pair: default profile label uses first 4 chars when label is empty', async (t) => {
  stubNavigator(t, { userAgentData: { brands: [{ brand: 'Google Chrome' }] }, userAgent: 'Chrome/120', locks: { request: async (_n, fn) => fn() } });
  await chrome.storage.local.set({ instanceId: 'a1b2c3d4-5678-90ab-cdef-111213141516' });
  const bodies = [];
  const fetchMock = async (_url, init) => {
    bodies.push(JSON.parse(init.body));
    return new Response(JSON.stringify({ token: 'tok-2' }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  await pair('CODE1', '', fetchMock);
  await pair('CODE2', '   ', fetchMock);
  assert.equal(bodies[0].profile_label, 'Profile a1b2');
  assert.equal(bodies[1].profile_label, 'Profile a1b2');
});

test('pair: maps 400/409/429/500 to clear errors', async (t) => {
  stubNavigator(t, { userAgentData: { brands: [{ brand: 'Google Chrome' }] }, userAgent: 'Chrome/120', locks: { request: async (_n, fn) => fn() } });
  await chrome.storage.local.set({ instanceId: 'a1b2c3d4-5678-90ab-cdef-111213141516' });
  const cases = [
    [400, 'Invalid or expired code.'],
    [409, 'This browser profile is already paired.'],
    [429, 'Too many wrong codes, wait a minute.'],
    [500, 'Pairing failed (500).'],
  ];
  for (const [status, message] of cases) {
    await assert.rejects(
      () => pair('CODE', 'Work', async () => new Response(null, { status })),
      (err) => err instanceof Error && err.message === message,
    );
  }
});

test('unpair: posts /unpair with auth headers and clears token', async (t) => {
  stubNavigator(t, { userAgentData: { brands: [{ brand: 'Google Chrome' }] }, userAgent: 'Chrome/120', locks: { request: async (_n, fn) => fn() } });
  await chrome.storage.local.set({ token: 'my-tok', instanceId: 'a1b2c3d4-5678-90ab-cdef-111213141516' });
  let seen;
  const fetchMock = async (url, init) => {
    seen = { url, init };
    return new Response(null, { status: 200 });
  };
  await unpair(fetchMock);
  assert.ok(seen.url.endsWith('/unpair'));
  assert.equal(seen.init.method, 'POST');
  assert.equal(seen.init.headers.authorization, 'Bearer my-tok');
  assert.equal(seen.init.headers['x-oppwire-instance'], 'a1b2c3d4-5678-90ab-cdef-111213141516');
  assert.equal(chromeData.token, undefined);
});

test('unpair: clears token even when backend request throws', async (t) => {
  stubNavigator(t, { userAgentData: { brands: [{ brand: 'Google Chrome' }] }, userAgent: 'Chrome/120', locks: { request: async (_n, fn) => fn() } });
  await chrome.storage.local.set({ token: 'my-tok', instanceId: 'a1b2c3d4-5678-90ab-cdef-111213141516' });
  await unpair(async () => { throw new Error('network down'); });
  assert.equal(chromeData.token, undefined);
});

test('unpair: skips network call when no token is stored', async (t) => {
  stubNavigator(t, { userAgentData: { brands: [{ brand: 'Google Chrome' }] }, userAgent: 'Chrome/120', locks: { request: async (_n, fn) => fn() } });
  await chrome.storage.local.set({ instanceId: 'a1b2c3d4-5678-90ab-cdef-111213141516' });
  let called = false;
  await unpair(async () => { called = true; return new Response(null, { status: 200 }); });
  assert.equal(called, false);
  assert.equal(chromeData.token, undefined);
});

test('browserName: detects Edge/Brave/Opera/Vivaldi from brands and Firefox/Chrome from userAgent', async (t) => {
  const cases = [
    [{ brands: [{ brand: 'Microsoft Edge' }, { brand: 'Chromium' }], ua: '' }, 'Edge'],
    [{ brands: [{ brand: 'Brave' }], ua: '' }, 'Brave'],
    [{ brands: [{ brand: 'Opera' }], ua: '' }, 'Opera'],
    [{ brands: [{ brand: 'Vivaldi' }], ua: '' }, 'Vivaldi'],
    [{ brands: [], ua: 'Mozilla/5.0 Firefox/123.0' }, 'Firefox'],
    [{ brands: [], ua: 'Mozilla/5.0 Chrome/123.0' }, 'Chrome'],
  ];
  for (const [{ brands, ua }, expected] of cases) {
    stubNavigator(t, { userAgentData: { brands }, userAgent: ua, locks: { request: async (_n, fn) => fn() } });
    assert.equal(browserName(), expected);
  }
});

test('dev() and trace(): logs only when unpacked manifest has no update_url', async (t) => {
  const calls = stubConsoleDebug(t);
  globalThis.chrome.runtime = { getManifest: () => ({ version: '1.0' }) };
  assert.equal(dev(), true);
  trace('step', 'detail');
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], ['[oppwire] step', 'detail']);

  globalThis.chrome.runtime = { getManifest: () => ({ version: '1.0', update_url: 'https://example.com' }) };
  assert.equal(dev(), false);
  trace('step2', 'detail2');
  assert.equal(calls.length, 1);

  globalThis.chrome.runtime = { getManifest: () => null };
  assert.equal(dev(), false);
  trace('step3', 'detail3');
  assert.equal(calls.length, 1);
});