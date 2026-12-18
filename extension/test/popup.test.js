import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setStatus, getStatus } from '../lib/settings.js';
import { installChrome, loadHtml } from './helpers.js';

async function openPopup(name) {
  const data = installChrome();
  data.autorun = { state: 'done', results: { x: { status: 'done', collected: 3 } } };
  chrome.runtime = { sendMessage: async () => ({/* empty */}) };
  const { window } = loadHtml('../popup/popup.html', 'chrome-extension://test/popup/popup.html');
  globalThis.document = window.document;
  globalThis.matchMedia = () => ({ matches: false });
  globalThis.fetch = async () => { throw new Error('offline'); };
  globalThis.setInterval = () => 0;

  await import(`../popup/popup.js?${name}`);
  const status = () => window.document.getElementById('auto-status').textContent;
  for (let i = 0; i < 100 && !status(); i++) await new Promise((r) => setTimeout(r, 10));

  return window.document;
}

test('popup builds and renders the auto-scroll rows, including last-run results', async () => {
  const doc = await openPopup('auto');
  assert.equal(doc.querySelectorAll('#auto-sites .auto-site').length, 4);
  assert.match(doc.getElementById('auto-status').textContent, /X3 collected, done/);
});

test('Flush now delegates to the worker and renders its updated status', async () => {
  const doc = await openPopup('flush');
  const messages = [];
  chrome.runtime.sendMessage = async (message) => {
    messages.push(message);
    await chrome.storage.local.set({ token: 'paired', status: { authFailed: true } });
    return { sent: 0, reason: 'auth' };
  };
  globalThis.fetch = async () => ({ ok: true });
  doc.getElementById('flush').click();
  const status = () => doc.getElementById('status').textContent;
  for (let i = 0; i < 100 && !status().includes('rejected'); i++) await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(messages, [{ type: 'flush-now' }]);
  assert.match(status(), /rejected/);
});

test('concurrent health and flush patches retain both updates', async (t) => {
  installChrome();
  // Node 22 has no Web Locks. Queue requests by name like the browser does.
  if (!navigator.locks) {
    const queues = new Map();
    navigator.locks = { request(name, fn) {
      const result = (queues.get(name) ?? Promise.resolve()).then(fn);
      queues.set(name, result);
      return result;
    } };
    t.after(() => { delete navigator.locks; });
  }
  const flush = { authFailed: true, failures: 2, backoffUntil: 5000, lastFlushAt: 1000 };
  await Promise.all([setStatus(flush), setStatus({ backend: 'down' })]);
  assert.deepEqual(await getStatus(), { ...flush, backend: 'down', lastError: null });
});
