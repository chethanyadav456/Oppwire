import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { JSDOM } from 'jsdom';
import { createOverlay } from '../content/overlay.js';

class FakeIO {
  static last;
  constructor(cb) { this.cb = cb; this.observed = new Set(); FakeIO.last = this; }
  observe(node) { this.observed.add(node); }
  unobserve(node) { this.observed.delete(node); }
  disconnect() { this.observed.clear(); }
  fire(target, isIntersecting) { this.cb([{ target, isIntersecting }]); }
}

const info = () => ({ paired: 'yes', auto: { state: 'off', collected: 0, target: 0 }, stats: { seen: 0, parsed: 0, failed: 0 }, sent: 0, stored: 0 });
let doc, ticks, overlay;

beforeEach(() => {
  doc = new JSDOM('<body></body>').window.document;
  ticks = [];
  overlay = createOverlay({
    site: 'x', getInfo: info, doc, win: doc.defaultView, IO: FakeIO,
    raf: (f) => f(), later: (f) => f(), every: (f) => { ticks.push(f); return ticks.length; }, stopEvery: () => {}, now: () => 0,
  });
});

const post = (id) => { const n = doc.createElement('article'); n.id = id; doc.body.append(n); return n; };

test('a post detached while leaving the viewport is forgotten', () => {
  const node = post('a');
  overlay.onState(node, 'detected');
  FakeIO.last.fire(node, true);
  node.remove();
  FakeIO.last.fire(node, false);
  assert.equal(FakeIO.last.observed.has(node), false);
  overlay.destroy();
});

test('a post detached after it already left the viewport is pruned on the next tick', () => {
  const node = post('a');
  const kept = post('b');
  overlay.onState(node, 'detected');
  overlay.onState(kept, 'detected');
  FakeIO.last.fire(node, true);
  FakeIO.last.fire(node, false); // scrolled away while still in the page
  node.remove(); // the feed recycles it later: no observer entry for this
  assert.equal(FakeIO.last.observed.has(node), true);
  ticks.forEach((t) => t());
  assert.equal(FakeIO.last.observed.has(node), false);
  assert.equal(FakeIO.last.observed.has(kept), true, 'posts still on the page stay tracked');
  overlay.destroy();
});

function spyAttachShadow(d) {
  const proto = d.defaultView.Element.prototype;
  const orig = proto.attachShadow;
  let seen;
  proto.attachShadow = function (opts) {
    const shadow = orig.call(this, opts);
    seen = { opts, shadow, host: this };
    return shadow;
  };
  return { get seen() { return seen; }, restore() { proto.attachShadow = orig; } };
}

test('closed Shadow DOM + panel toggle', () => {
  const d = new JSDOM('<body></body>', { url: 'https://example.com' }).window.document;
  const spy = spyAttachShadow(d);
  try {
    const o = createOverlay({
      site: 'x', getInfo: info, doc: d, win: d.defaultView, IO: FakeIO,
      raf: (f) => f(), later: (f) => f(), every: () => 1, stopEvery: () => {}, now: () => 0,
    });
    assert.equal(spy.seen.opts.mode, 'closed');
    const host = d.getElementById('oppwire-overlay');
    assert.ok(host);
    assert.equal(host.shadowRoot, null);

    const shadow = spy.seen.shadow;
    const panel = shadow.querySelector('.panel');
    const toggle = shadow.querySelector('button');
    assert.ok(panel);
    assert.ok(toggle);
    assert.equal(toggle.textContent, '–');
    assert.equal(toggle.getAttribute('aria-expanded'), 'true');
    assert.equal(toggle.getAttribute('aria-label'), 'Collapse panel');

    toggle.click();
    assert.ok(panel.classList.contains('collapsed'));
    assert.equal(toggle.textContent, '+');
    assert.equal(toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(toggle.getAttribute('aria-label'), 'Expand panel');

    toggle.click();
    assert.equal(panel.classList.contains('collapsed'), false);
    assert.equal(toggle.textContent, '–');
    assert.equal(toggle.getAttribute('aria-expanded'), 'true');
    assert.equal(toggle.getAttribute('aria-label'), 'Collapse panel');
    o.destroy();
  } finally {
    spy.restore();
  }
});

test('350ms dwell timer keeps parsing until delayed callback runs', () => {
  const d = new JSDOM('<body></body>', { url: 'https://example.com' }).window.document;
  const spy = spyAttachShadow(d);
  let t = 100;
  const laterCalls = [];
  try {
    const o = createOverlay({
      site: 'x', getInfo: info, doc: d, win: d.defaultView, IO: FakeIO,
      raf: (f) => f(), later: (fn, ms) => laterCalls.push({ fn, ms }), every: () => 1, stopEvery: () => {}, now: () => t,
    });
    const node = d.createElement('article');
    d.body.append(node);
    o.onState(node, 'parsing');
    FakeIO.last.fire(node, true);
    t = 200;
    o.onState(node, 'parsed', { post: { source: 'x', native_id: '1', author: 'A', text: 'hi' } });

    assert.equal(laterCalls.length, 1);
    assert.equal(laterCalls[0].ms, 250);
    const badge = spy.seen.shadow.querySelector('.badge');
    assert.ok(badge);
    assert.equal(badge.textContent, 'parsing…');

    laterCalls[0].fn();
    assert.equal(badge.textContent, 'parsed ✓');
    o.destroy();
  } finally {
    spy.restore();
  }
});

test('LOG_MAX = 5 and ${source}:${native_id} dedup keeps newest 5 entries', () => {
  const d = new JSDOM('<body></body>', { url: 'https://example.com' }).window.document;
  const spy = spyAttachShadow(d);
  try {
    const o = createOverlay({
      site: 'x', getInfo: info, doc: d, win: d.defaultView, IO: FakeIO,
      raf: (f) => f(), later: (f) => f(), every: () => 1, stopEvery: () => {}, now: () => 0,
    });
    const ids = ['1', '2', '3', '4', '5', '6', '2']; // 7 emits, '2' repeats
    for (const id of ids) {
      const node = d.createElement('article');
      d.body.append(node);
      o.onState(node, 'parsed', { post: { source: 'x', native_id: id, author: `A${id}`, text: `line ${id}` } });
    }
    const items = [...spy.seen.shadow.querySelectorAll('.log li')];
    assert.equal(items.length, 5);
    // Newest first; duplicate of '2' was ignored, so order is 6,5,4,3,2
    assert.match(items[0].textContent, /A6/);
    assert.match(items[0].textContent, /line 6/);
    assert.match(items[4].textContent, /A2/);
    assert.match(items[4].textContent, /line 2/);
    const texts = items.map((li) => li.textContent);
    assert.equal(texts.filter((t) => t.includes('A2')).length, 1);
    o.destroy();
  } finally {
    spy.restore();
  }
});

test('destroy() cleans up listeners, observer, timer, and host', () => {
  const d = new JSDOM('<body></body>', { url: 'https://example.com' }).window.document;
  const win = d.defaultView;
  let disconnected = false;
  class SpyIO extends FakeIO {
    disconnect() { disconnected = true; super.disconnect(); }
  }

  const removed = [];
  const origRemove = win.removeEventListener.bind(win);
  win.removeEventListener = (type, fn, opts) => { removed.push({ type, fn, opts }); return origRemove(type, fn, opts); };

  const stopCalls = [];
  let timerId = 77;
  const o = createOverlay({
    site: 'x', getInfo: info, doc: d, win, IO: SpyIO,
    raf: (f) => f(), later: (f) => f(), every: () => timerId, stopEvery: (id) => stopCalls.push(id), now: () => 0,
  });

  const host = d.getElementById('oppwire-overlay');
  assert.ok(host);
  assert.equal(host.isConnected, true);

  o.destroy();

  assert.deepEqual(stopCalls, [77]);
  assert.equal(disconnected, true);
  assert.ok(removed.some((r) => r.type === 'scroll' && r.opts && r.opts.capture === true));
  assert.ok(removed.some((r) => r.type === 'resize'));
  assert.equal(d.getElementById('oppwire-overlay'), null);
  assert.equal(host.isConnected, false);
});