/** Behavioral tests for the interactive ui controls, rendered into jsdom through the shared harness. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import '../lib/testdom-setup.ts';
import React from 'react';
import { click, flush, input, keydown, render } from '../lib/testdom.ts';
import { Checkbox } from './Checkbox.tsx';
import { ChipInput } from './ChipInput.tsx';
import { Dialog } from './Dialog.tsx';
import { SegmentedControl } from './SegmentedControl.tsx';
import { Select } from './Select.tsx';
import { Tabs } from './Tabs.tsx';

const h = React.createElement;

test('Select opens on click, picks one option, and reports the selection', async () => {
  let picked: string[] = [];
  const r = render(h(Select, {
    label: 'Source',
    options: [{ value: 'x', label: 'X' }, { value: 'linkedin', label: 'LinkedIn' }],
    onChange: (v: string[]) => { picked = v; },
  }));
  assert.equal(r.container.querySelector('[role="listbox"]'), null, 'closed at first');
  click(r.container.querySelector('button')!);
  await flush();
  assert.ok(r.container.querySelector('[role="listbox"]'), 'open after the click');
  const options = r.container.querySelectorAll('[role="option"]');
  assert.equal(options.length, 2);
  keydown(options[1], { key: 'Enter' });
  await flush();
  assert.deepEqual(picked, ['linkedin']);
  assert.equal(r.container.querySelector('[role="listbox"]'), null, 'single-select closes after picking');
  r.unmount();
});

test('Select multi-select toggles options without closing', async () => {
  const picked: string[][] = [];
  const r = render(h(Select, {
    label: 'Category', isMultiple: true,
    options: [{ value: 'event', label: 'Event' }, { value: 'news', label: 'News' }],
    onChange: (v: string[]) => picked.push(v),
  }));
  click(r.container.querySelector('button')!);
  await flush();
  click(r.container.querySelectorAll('[role="option"]')[0]);
  await flush();
  click(r.container.querySelectorAll('[role="option"]')[1]);
  await flush();
  assert.deepEqual(picked.at(-1), ['event', 'news']);
  assert.ok(r.container.querySelector('[role="listbox"]'), 'multi stays open');
  click(r.container.querySelectorAll('[role="option"]')[0]);
  await flush();
  assert.deepEqual(picked.at(-1), ['news'], 'clicking again removes the option');
  r.unmount();
});

test('Select closes on Escape', async () => {
  const r = render(h(Select, { label: 'S', options: [{ value: 'a', label: 'A' }] }));
  click(r.container.querySelector('button')!);
  await flush();
  keydown(document, { key: 'Escape' });
  await flush();
  assert.equal(r.container.querySelector('[role="listbox"]'), null);
  r.unmount();
});

test('ChipInput adds a chip on Enter and removes it from its button', async () => {
  const changes: string[][] = [];
  const r = render(h(ChipInput, { label: 'Keywords', placeholder: 'add', onChange: (v: string[]) => changes.push(v) }));
  const field = r.container.querySelector('input')!;
  input(field, 'rust');
  keydown(field, { key: 'Enter' });
  await flush();
  assert.deepEqual(changes.at(-1), ['rust']);
  assert.ok(r.container.textContent!.includes('rust'));
  input(field, 'rust');
  keydown(field, { key: 'Enter' });
  await flush();
  assert.deepEqual(changes.at(-1), ['rust'], 'duplicates are ignored');
  click(r.container.querySelector('[aria-label="Remove rust"]')!);
  await flush();
  assert.deepEqual(changes.at(-1), []);
  r.unmount();
});

test('Dialog renders aria-modal and closes on Escape and on the close button', async () => {
  let closes = 0;
  const r = render(h(Dialog, { title: 'Hello', onClose: () => closes++ }, h('p', null, 'body')));
  const dlg = r.container.querySelector('[role="dialog"]') ?? document.querySelector('[role="dialog"]');
  assert.ok(dlg, 'dialog renders');
  assert.equal(dlg!.getAttribute('aria-modal'), 'true');
  keydown(document, { key: 'Escape' });
  await flush();
  assert.equal(closes, 1, 'Escape closes');
  r.unmount();

  const r2 = render(h(Dialog, { title: 'Again', onClose: () => closes++ }, h('p', null, 'body')));
  const btn = (r2.container.querySelector('[role="dialog"]') ?? document.querySelector('[role="dialog"]'))!.querySelector('button[aria-label="Close (esc)"]');
  assert.ok(btn, 'close button exists');
  click(btn!);
  await flush();
  assert.equal(closes, 2, 'close button closes');
  r2.unmount();
});

test('SegmentedControl switches the active segment and reports it', async () => {
  const seen: string[] = [];
  const r = render(h(SegmentedControl, {
    label: 'View', value: 'list', onChange: (v: string) => seen.push(v),
    options: [{ value: 'list', label: 'List' }, { value: 'table', label: 'Table' }],
  }));
  const radios = r.container.querySelectorAll('[role="radio"]');
  assert.equal(radios.length, 2);
  assert.equal(radios[0].getAttribute('aria-checked'), 'true');
  click(radios[1]);
  await flush();
  assert.deepEqual(seen, ['table']);
  r.unmount();
});

test('Tabs expose tab roles and report selection', async () => {
  const seen: string[] = [];
  const r = render(h(Tabs, {
    label: 'Sections',
    onChange: (v: string) => seen.push(v),
    items: [{ value: 'one', label: 'One' }, { value: 'two', label: 'Two' }],
  }));
  const tabs = r.container.querySelectorAll('[role="tab"]');
  assert.equal(tabs.length, 2);
  assert.equal(tabs[0].getAttribute('aria-selected'), 'true', 'first tab selected by default');
  click(tabs[1]);
  await flush();
  assert.deepEqual(seen, ['two']);
  assert.equal(tabs[1].getAttribute('aria-selected'), 'true');
  keydown(tabs[1], { key: 'ArrowLeft' });
  await flush();
  assert.deepEqual(seen, ['two', 'one'], 'arrow keys move the selection');
  r.unmount();
});

test('Checkbox toggles through the label and reports the new state', async () => {
  const states: boolean[] = [];
  const r = render(h(Checkbox, { label: 'Enabled', onChange: (on: boolean) => states.push(on) }));
  click(r.container.querySelector('input')!);
  await flush();
  assert.deepEqual(states, [true]);
  click(r.container.querySelector('input')!);
  await flush();
  assert.deepEqual(states, [true, false]);
  r.unmount();
});
