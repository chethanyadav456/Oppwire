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
