import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { JSDOM } from 'jsdom';
import { createScanner } from '../content/scanner.js';

class FakeMO {
  static last;
  constructor(cb) { this.cb = cb; this.observed = null; this.disconnected = false; FakeMO.last = this; }
  observe(root) { this.observed = root; this.disconnected = false; }
  disconnect() { this.disconnected = true; }
  fire(...targets) { this.cb(targets.map((target) => ({ target }))); }
}

let doc, timers, sent;
const later = (fn) => timers.push(fn);
const runTimers = () => timers.splice(0).forEach((t) => t());
const extractor = {
  siteId: 'x', version: '1',
  findPostNodes: (root) => [...root.querySelectorAll('article')],
  parse(node) { return node.dataset.bad ? null : { source: 'x', native_id: node.dataset.id ?? node.id, extractor_version: '1' }; },
};
const add = (id, attrs = '') => { doc.body.insertAdjacentHTML('beforeend', `<article id="${id}" ${attrs}></article>`); return doc.getElementById(id); };
const make = (o = {/* empty */}) => createScanner({ extractor, getRoot: () => doc.body, send: (p) => sent.push(...p), MO: FakeMO, later, ...o });

beforeEach(() => { doc = new JSDOM('<body></body>').window.document; timers = []; sent = []; });

test('parses posts already on the page immediately, without waiting for a scroll', () => {
  add('a'); add('b');
  make();
  assert.deepEqual(sent.map((p) => p.native_id), ['a', 'b']);
});

test('parses posts added later, throttled into one scan', () => {
  make();
  const a = add('a'); add('b');
  FakeMO.last.fire(a, doc.body); FakeMO.last.fire(a);
  assert.equal(timers.length, 2, 'one throttled scan plus the sweep timer');
  runTimers();
  assert.deepEqual(sent.map((p) => p.native_id), ['a', 'b']);
});

test('never sends the same post twice', () => {
  const a = add('a');
  make();
  FakeMO.last.fire(a, doc.body); runTimers();
  runTimers();
  assert.equal(sent.length, 1);
});

test('retries a node that was still hydrating and parses it once ready', () => {
  const a = add('a', 'data-bad="1"');
  make();
  assert.deepEqual(sent, []);
  runTimers(); // sweep, still not ready
  delete a.dataset.bad;
  runTimers(); // next sweep
  assert.deepEqual(sent.map((p) => p.native_id), ['a']);
});

test('gives up on a node after repeated failures and counts it as failed', () => {
  add('a', 'data-bad="1"');
  const s = make();
  for (let i = 0; i < 8; i++) runTimers();
  assert.deepEqual(s.stats(), { seen: 1, parsed: 0, failed: 1 });
});

test('a recycled node that now holds a different post is parsed again', () => {
  const a = add('a', 'data-id="one"');
  make();
  a.dataset.id = 'two';
  FakeMO.last.fire(a); runTimers();
  assert.deepEqual(sent.map((p) => p.native_id), ['one', 'two']);
});

test('a mutation inside an already parsed post does not re-send it', () => {
  const a = add('a');
  make();
  FakeMO.last.fire(a); runTimers();
  assert.equal(sent.length, 1);
});

test('a throwing extractor does not escape', () => {
  add('a');
  assert.doesNotThrow(() => make({ extractor: { ...extractor, parse() { throw new Error('selector broke'); } } }));
});

test('re-attaches to the new root after an SPA navigation replaces the body', () => {
  add('a');
  let root = doc.body;
  make({ getRoot: () => root });
  const first = FakeMO.last;
  root = doc.createElement('div');
  root.innerHTML = '<article id="b"></article>';
  runTimers(); // sweep notices the swap
  assert.equal(first.observed, root);
  assert.deepEqual(sent.map((p) => p.native_id), ['a', 'b']);
});

test('counters report seen, parsed and failed to the logger', () => {
  add('a'); add('b', 'data-bad="1"');
  const logs = [];
  make({ log: (site, s) => logs.push([site, s]) });
  assert.deepEqual(logs.at(-1), ['x', { seen: 2, parsed: 1, failed: 0 }]);
});

test('stop() disconnects the observer and ends the sweep', () => {
  const s = make();
  s.stop();
  assert.ok(FakeMO.last.disconnected);
  runTimers();
  assert.equal(timers.length, 0);
});

test('a failed node that keeps mutating is counted as failed once, and not at all once it parses', () => {
  const a = add('a', 'data-bad="1"');
  const s = make();
  for (let i = 0; i < 8; i++) runTimers();
  assert.equal(s.stats().failed, 1);
  FakeMO.last.fire(a); // an ad or placeholder updating itself
  for (let i = 0; i < 8; i++) runTimers();
  assert.equal(s.stats().failed, 1, 'one unparseable node is one failure, however often it changes');
  delete a.dataset.bad;
  FakeMO.last.fire(a); runTimers();
  assert.deepEqual(s.stats(), { seen: 1, parsed: 1, failed: 0 });
});

test('a post whose video player mounts after the first scan is sent once more with the video', () => {
  const video = { ...extractor, parse: (node) => ({ ...extractor.parse(node), media: node.dataset.video ? [{ type: 'video', url: 'https://video.example/v.mp4' }] : [] }) };
  const a = add('a');
  const s = make({ extractor: video });
  assert.equal(sent.length, 1);
  a.dataset.video = '1';
  FakeMO.last.fire(a); runTimers();
  assert.equal(sent.length, 2);
  assert.equal(sent[1].media[0].type, 'video');
  FakeMO.last.fire(a); runTimers();
  assert.equal(sent.length, 2, 'not sent a third time');
  assert.equal(s.stats().parsed, 1, 'still one post');
});
