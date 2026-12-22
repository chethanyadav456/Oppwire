/** Behavioral tests for the global keymap: chords, single keys, the typing guard and modal suppression. */
import '../lib/testdom-setup.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import React from 'react';
import { flush, keydown, render } from '../lib/testdom.ts';
import { useKeymap, type Keymap } from './useKeymap.ts';

const h = React.createElement;

function probe(map: Partial<Keymap>, enabled = true) {
  const calls: string[] = [];
  const full = Object.fromEntries(['move', 'open', 'escape', 'save', 'dismiss', 'done', 'openOriginal', 'palette', 'goto', 'toggleSidebar', 'help']
    .map((k) => [k, map[k as keyof Keymap] ?? (() => { calls.push(k); })])) as unknown as Keymap;
  function Probe() {
    useKeymap(full, enabled);
    return null;
  }
  const r = render(h(Probe));
  return { calls, unmount: r.unmount };
}

test('j and k move the selection, Enter opens', async () => {
  const p = probe({});
  keydown(document.body, { key: 'j' });
  keydown(document.body, { key: 'k' });
  keydown(document.body, { key: 'Enter' });
  await flush();
  assert.deepEqual(p.calls, ['move', 'move', 'open']);
  p.unmount();
});

test('s, d, e, o trigger the post actions', async () => {
  const p = probe({});
  for (const key of ['s', 'd', 'e', 'o']) keydown(document.body, { key });
  await flush();
  assert.deepEqual(p.calls, ['save', 'dismiss', 'done', 'openOriginal']);
  p.unmount();
});

test('the g chord reaches today, feed, calendar and saved', async () => {
  const gotos: string[] = [];
  const p = probe({ goto: ((to: string) => gotos.push(to)) as never });
  for (const key of ['t', 'f', 'c', 's']) {
    keydown(document.body, { key: 'g' });
    keydown(document.body, { key });
  }
  await flush();
  assert.deepEqual(gotos, ['today', 'feed', 'calendar', 'saved']);
  p.unmount();
});

test('an expired g does not navigate', async () => {
  const gotos: string[] = [];
  const realNow = Date.now;
  const p = probe({ goto: ((to: string) => gotos.push(to)) as never });
  keydown(document.body, { key: 'g' });
  const past = realNow();
  Date.now = () => past + 2000; // the chord times out after a second
  keydown(document.body, { key: 't' });
  Date.now = realNow;
  await flush();
  assert.deepEqual(gotos, []);
  p.unmount();
});

test('typing in a field suppresses single keys but keeps cmd-k and escape', async () => {
  const p = probe({});
  const field = document.createElement('input');
  document.body.appendChild(field);
  keydown(field, { key: 'j' });
  keydown(field, { key: 'k', metaKey: true });
  keydown(field, { key: 'Escape' });
  await flush();
  assert.deepEqual(p.calls, ['palette', 'escape'], 'j is swallowed, the chord and escape still fire');
  field.remove();
  p.unmount();
});

test('an aria-modal dialog suppresses the keymap', async () => {
  const p = probe({});
  const dlg = document.createElement('div');
  dlg.setAttribute('aria-modal', 'true');
  document.body.appendChild(dlg);
  keydown(document.body, { key: 'j' });
  keydown(document.body, { key: 'g' });
  keydown(document.body, { key: 't' });
  await flush();
  assert.deepEqual(p.calls, []);
  dlg.remove();
  p.unmount();
});

test('? opens help and cmd-backslash toggles the sidebar', async () => {
  const p = probe({});
  keydown(document.body, { key: '?' });
  keydown(document.body, { key: '\\', metaKey: true });
  await flush();
  assert.deepEqual(p.calls, ['help', 'toggleSidebar']);
  p.unmount();
});

test('Enter on a button keeps its own meaning', async () => {
  const p = probe({});
  const btn = document.createElement('button');
  document.body.appendChild(btn);
  keydown(btn, { key: 'Enter' });
  await flush();
  assert.deepEqual(p.calls, [], 'open is not triggered');
  btn.remove();
  p.unmount();
});
