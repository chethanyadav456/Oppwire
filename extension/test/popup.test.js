import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setStatus, getStatus } from '../lib/settings.js';
import { installChrome, loadHtml } from './helpers.js';

let refresh; // the popup's 5-second render

async function openPopup(name, setup = () => {}) {
  const data = installChrome();
  data.autorun = { state: 'done', results: { x: { status: 'done', collected: 3 } } };
  chrome.runtime = { sendMessage: async () => ({/* empty */}) };
  setup(data);
  const { window } = loadHtml('../popup/popup.html', 'chrome-extension://test/popup/popup.html');
  globalThis.document = window.document;
  globalThis.matchMedia = () => ({ matches: false });
  globalThis.fetch = async () => { throw new Error('offline'); };
  globalThis.setInterval = (fn) => { refresh = fn; return 0; };

  await import(`../popup/popup.js?${name}`);
  const status = () => window.document.getElementById('auto-status').textContent;
  for (let i = 0; i < 100 && !status(); i++) await new Promise((r) => setTimeout(r, 10));

  return window.document;
}

const waitFor = async (fn) => { for (let i = 0; i < 100 && !fn(); i++) await new Promise((r) => setTimeout(r, 10)); };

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

test('Save reports an invalid port and confirms a saved one', async () => {
  const doc = await openPopup('port');
  const port = doc.getElementById('port');
  const msg = () => doc.getElementById('port-msg').textContent;
  port.value = '80';
  doc.getElementById('save-port').click();
  await waitFor(() => msg());
  assert.match(msg(), /1024 to 65535/);
  port.value = '48000';
  doc.getElementById('save-port').click();
  await waitFor(() => /Saved/.test(msg()));
  assert.match(msg(), /48000/);
});

test('Flush now reports what the worker sent and dropped', async () => {
  const doc = await openPopup('flush-msg');
  chrome.runtime.sendMessage = async () => ({ sent: 7, dropped: 2 });
  doc.getElementById('flush').click();
  const msg = () => doc.getElementById('flush-msg').textContent;
  await waitFor(() => msg());
  assert.match(msg(), /7 sent/);
  assert.match(msg(), /2 dropped/);
});

test('Escape closes the pair popover and returns focus to its toggle', async () => {
  const doc = await openPopup('escape');
  const toggle = doc.getElementById('pair-toggle');
  const pop = doc.getElementById('pair-pop');
  const escape = () => doc.dispatchEvent(new doc.defaultView.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  escape();
  assert.equal(pop.hidden, true, 'a closed popover stays closed');
  toggle.click();
  assert.equal(pop.hidden, false);
  assert.equal(doc.activeElement, doc.getElementById('code'));
  escape();
  assert.equal(pop.hidden, true);
  assert.equal(doc.activeElement, toggle);
});

test('auto-status shows the next scheduled run when periodic Auto-Scroll is on', async () => {
  const when = Date.now() + 2 * 3600_000;
  const doc = await openPopup('alarm', (data) => {
    data.settings = { auto: { enabled: true, everyHours: 2 } };
    chrome.alarms = { get: async (name) => ({ name, scheduledTime: when }) };
  });
  const status = doc.getElementById('auto-status').textContent;
  assert.match(status, /Next auto run/);
  assert.ok(status.includes(new Date(when).toLocaleTimeString()));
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

test('the 5-second refresh keeps a port being typed and reuses the site switches', async () => {
  const doc = await openPopup('refresh');
  const port = doc.getElementById('port');
  const boxes = [...doc.querySelectorAll('#sites input')];
  assert.equal(boxes.length, 4);
  boxes[0].focus();
  await refresh();
  assert.deepEqual([...doc.querySelectorAll('#sites input')], boxes, 'switches are updated in place, not rebuilt');
  assert.equal(doc.activeElement, boxes[0], 'keyboard focus stays on the switch');
  port.focus();
  port.value = '4800';
  await refresh();
  assert.equal(port.value, '4800', 'a refresh must not overwrite what is being typed');
});
