/** Behavioral tests for the selection provider, the post action guards and the command palette. */
import '../lib/testdom-setup.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import React, { act } from 'react';
import { flush, input, keydown, render } from '../lib/testdom.ts';
import { CommandPalette } from '../ui/CommandPalette.tsx';
import { safeHttp } from './actions.ts';
import { SelectionProvider, useListIds, useSelection } from './selection.tsx';

const h = React.createElement;

test('safeHttp only passes http(s) URLs', () => {
  assert.equal(safeHttp('https://x.com/post'), 'https://x.com/post');
  assert.equal(safeHttp('http://example.com'), 'http://example.com');
  assert.equal(safeHttp('javascript:alert(1)'), null);
  assert.equal(safeHttp('data:text/html,x'), null);
  assert.equal(safeHttp('file:///etc/passwd'), null);
  assert.equal(safeHttp('ftp://files'), null);
  assert.equal(safeHttp(''), null);
  assert.equal(safeHttp(null), null);
  assert.equal(safeHttp('  HTTPS://UPPER.example'), null, 'leading whitespace is not cleaned up for the user');
});

function selectionProbe(ids: string[]) {
  const state: { current: { selectedId: string | null; detailOpen: boolean } } = { current: { selectedId: null, detailOpen: false } };
  function Reader() {
    const sel = useSelection();
    state.current = { selectedId: sel.selectedId, detailOpen: sel.detailOpen };
    return null;
  }
  function Registrar() {
    useListIds(ids);
    return null;
  }
  const api: { sel: ReturnType<typeof useSelection> | null } = { sel: null };
  function Grabber() {
    api.sel = useSelection();
    return null;
  }
  const r = render(h(SelectionProvider, null, h(Reader), h(Registrar), h(Grabber)));
  return { state, api, unmount: r.unmount };
}

test('selection moves through registered ids and opens the detail', async () => {
  const p = selectionProbe(['a', 'b', 'c']);
  await flush();
  act(() => p.api.sel!.move(1));
  await flush();
  assert.equal(p.state.current.selectedId, 'a', 'first move lands on the first post');
  act(() => p.api.sel!.move(1));
  act(() => p.api.sel!.move(1));
  await flush();
  assert.equal(p.state.current.selectedId, 'c');
  act(() => p.api.sel!.move(1));
  await flush();
  assert.equal(p.state.current.selectedId, 'c', 'clamped at the end');
  act(() => p.api.sel!.openSelected());
  await flush();
  assert.equal(p.state.current.detailOpen, true);
  act(() => p.api.sel!.closeDetail());
  await flush();
  assert.equal(p.state.current.detailOpen, false);
  p.unmount();
});

test('re-registering ids drops a selection that left the list', async () => {
  const idsHolder: { ids: string[] } = { ids: ['a', 'b'] };
  const state: { current: { selectedId: string | null; detailOpen: boolean } } = { current: { selectedId: null, detailOpen: false } };
  const api: { sel: ReturnType<typeof useSelection> | null } = { sel: null };
  function Reader() {
    const sel = useSelection();
    api.sel = sel;
    state.current = { selectedId: sel.selectedId, detailOpen: sel.detailOpen };
    return null;
  }
  function Registrar() {
    useListIds(idsHolder.ids);
    return null;
  }
  const r = render(h(SelectionProvider, null, h(Reader), h(Registrar)));
  act(() => api.sel!.select('a', true));
  await flush();
  assert.equal(state.current.detailOpen, true);
  idsHolder.ids = ['b', 'c']; // 'a' scrolled out of the filter
  r.unmount();
  const r2 = render(h(SelectionProvider, null, h(Reader), h(Registrar)));
  await flush();
  assert.equal(state.current.selectedId, null, 'a fresh provider starts empty');
  act(() => api.sel!.select('b', true));
  await flush();
  act(() => api.sel!.registerIds(['c']));
  await flush();
  assert.equal(state.current.selectedId, null, 'the selection clears when its post leaves the list');
  assert.equal(state.current.detailOpen, false);
  r2.unmount();
});

test('the command palette filters by label, hint and kbd, and runs the active item on Enter', async () => {
  const ran: string[] = [];
  const groups = [
    { label: 'Go', items: [{ label: 'Go to Saved', kbd: 'g s', onRun: () => ran.push('saved') }, { label: 'Go to Feed', kbd: 'g f', onRun: () => ran.push('feed') }] },
    { label: 'Do', items: [{ label: 'Save post', hint: 'bookmark the selection', onRun: () => ran.push('save') }] },
  ];
  const r = render(h(CommandPalette, { groups, onClose: () => ran.push('close') }));
  const field = r.container.querySelector('input')!;
  input(field, 'bookmark');
  await flush();
  const options = r.container.querySelectorAll('[role="option"]');
  assert.equal(options.length, 1, 'only the hint match survives');
  keydown(field, { key: 'Enter' });
  await flush();
  assert.deepEqual(ran, ['save', 'close'], 'runs the item and closes');
  r.unmount();
});

test('the palette finds commands by their shortcut label', async () => {
  const groups = [{ label: 'Go', items: [{ label: 'Go to Saved', kbd: 'g s', onRun: () => {/* empty */} }] }];
  const r = render(h(CommandPalette, { groups }));
  input(r.container.querySelector('input')!, 'g s');
  await flush();
  assert.equal(r.container.querySelectorAll('[role="option"]').length, 1, 'typing the chord finds the command');
  r.unmount();
});

test('the palette arrow keys move the active option', async () => {
  const ran: string[] = [];
  const groups = [{ label: 'Go', items: [{ label: 'One', onRun: () => ran.push('one') }, { label: 'Two', onRun: () => ran.push('two') }] }];
  const r = render(h(CommandPalette, { groups }));
  const field = r.container.querySelector('input')!;
  keydown(field, { key: 'ArrowDown' });
  keydown(field, { key: 'Enter' });
  await flush();
  assert.deepEqual(ran, ['two'], 'second item runs after one arrow down');
  r.unmount();
});
