import '../lib/testdom-setup.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import React from 'react';
import type { CustomFeed } from '../data/types';
import { click, flush, input, render } from '../lib/testdom.ts';
import { CustomFeedDialog } from './CustomFeedDialog.tsx';

const h = React.createElement;
const base: CustomFeed = { id: 'feed-1', name: '', icon: 'list', sources: [], categories: [], kinds: [], query: '', has_deadline: false };
const button = (root: HTMLElement, text: string) => [...root.ownerDocument.querySelectorAll('button')].find((b) => b.textContent?.includes(text));

test('the custom feed editor validates a name and saves the draft', async () => {
  const saved: CustomFeed[] = [];
  const r = render(h(CustomFeedDialog, { feed: base, isNew: true, onClose: () => {/* empty */}, onSave: (f: CustomFeed) => saved.push(f) }));
  await flush();
  assert.equal(button(r.container, 'Add feed')?.hasAttribute('disabled'), true);
  const name = r.container.querySelector('input')!;
  input(name, 'Hackathons');
  const deadline = r.container.querySelector('[role="switch"]')!;
  click(deadline);
  await flush();
  click(button(r.container, 'Add feed')!);
  await flush();
  assert.equal(saved.length, 1);
  assert.equal(saved[0].name, 'Hackathons');
  assert.equal(saved[0].has_deadline, true);
  assert.equal(saved[0].id, 'feed-1');
  r.unmount();
});

test('deleting an existing custom feed asks for confirmation and move buttons report direction', async () => {
  const calls: (string | number)[] = [];
  const feed = { ...base, name: 'Events' };
  const r = render(h(CustomFeedDialog, {
    feed, isNew: false, canMoveUp: true, canMoveDown: true, onClose: () => {/* empty */}, onSave: () => {/* empty */},
    onDelete: (id: string) => calls.push(id), onMove: (id: string, delta: number) => calls.push(delta),
  }));
  await flush();
  click(button(r.container, 'Delete')!);
  await flush();
  assert.deepEqual(calls, [], 'first click only confirms');
  click(button(r.container, 'Confirm delete')!);
  click(r.container.ownerDocument.querySelector('[aria-label="Move feed up"]')!);
  click(r.container.ownerDocument.querySelector('[aria-label="Move feed down"]')!);
  await flush();
  assert.deepEqual(calls, ['feed-1', -1, 1]);
  r.unmount();
});
