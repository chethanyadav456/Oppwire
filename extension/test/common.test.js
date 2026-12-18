import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { readText, abs, iso, outermost } from '../extractors/common.js';

test('readText: preserves <br> as newline and reads emoji alt text', () => {
  const doc = new JSDOM('<div id="a">line1<br>line2</div><div id="b"><img alt="🔥">hi</div>').window.document;
  assert.equal(readText(doc.getElementById('a')), 'line1\nline2');
  assert.equal(readText(doc.getElementById('b')), '🔥hi');
});

test('readText: normalizes tabs and NBSP and trims', () => {
  const doc = new JSDOM('<div id="a">hello\tworld</div><div id="b">hello\u00a0world</div><div id="c">  hello world  </div>').window.document;
  assert.equal(readText(doc.getElementById('a')), 'hello world');
  assert.equal(readText(doc.getElementById('b')), 'hello world');
  assert.equal(readText(doc.getElementById('c')), 'hello world');
});

test('readText: returns empty string for null/undefined/empty', () => {
  const doc = new JSDOM('<div id="a"></div>').window.document;
  assert.equal(readText(null), '');
  assert.equal(readText(undefined), '');
  assert.equal(readText(doc.getElementById('a')), '');
});

test('abs: resolves relative URLs and allows http/https', () => {
  const doc = new JSDOM('<div id="base"></div>', { url: 'https://x.com/home' }).window.document;
  const node = doc.getElementById('base');
  assert.equal(abs('/posts/1', node), 'https://x.com/posts/1');
  assert.equal(abs('https://other.com/page', node), 'https://other.com/page');
  assert.equal(abs('http://other.com/page', node), 'http://other.com/page');
});

test('abs: rejects javascript/data/ftp/empty/null', () => {
  const doc = new JSDOM('<div id="base"></div>', { url: 'https://x.com/home' }).window.document;
  const node = doc.getElementById('base');
  for (const href of ['javascript:alert(1)', 'data:text/html,<b>hi</b>', 'ftp://example.com/file', '', null, undefined]) {
    assert.equal(abs(href, node), null);
  }
});

test('iso: parses valid dates and rejects invalid values', () => {
  assert.equal(iso('2026-12-17T10:30:00.000Z'), '2026-12-17T10:30:00.000Z');
  assert.equal(iso(1734457800000), '2024-12-17T17:50:00.000Z');
  assert.equal(iso('not-a-date'), null);
  assert.equal(iso(''), null);
  assert.equal(Number.isNaN(NaN), true);
  assert.equal(iso(NaN), null);
});

test('outermost: keeps top-level elements and drops nested ones', () => {
  const doc = new JSDOM('<div id="root"><div id="parent"><div id="child1"></div><div id="child2"></div></div><div id="other"></div></div>').window.document;
  const parent = doc.getElementById('parent');
  const child1 = doc.getElementById('child1');
  const child2 = doc.getElementById('child2');
  const otherTop = doc.getElementById('other');
  assert.deepEqual(outermost([parent, child1, child2, otherTop]), [parent, otherTop]);
});