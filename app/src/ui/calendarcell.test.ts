/** Behavioral tests for CalendarCell: overflow expansion, collapse and event selection. */
import '../lib/testdom-setup.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import React from 'react';
import { click, flush, render } from '../lib/testdom.ts';
import { CalendarCell } from './CalendarCell.tsx';

const h = React.createElement;
const ev = (n: number) => Array.from({ length: n }, (_, i) => ({ title: `event ${i}`, category: 'event' as const }));

test('overflowing events hide behind +N more and expand on click', async () => {
  let expanded = false;
  function Host() {
    const [on, setOn] = React.useState(false);
    expanded = on;
    return h(CalendarCell, { day: 5, events: ev(5), isExpanded: on, onExpand: () => setOn(true), onCollapse: () => setOn(false) });
  }
  const r = render(h(Host));
  assert.equal(r.container.querySelectorAll('.ow-cal__ev').length, 3, 'capped at maxEvents');
  const more = r.container.querySelector('.ow-cal__more')!;
  assert.equal(more.textContent, '+2 more');
  click(more);
  await flush();
  assert.equal(expanded, true);
  assert.equal(r.container.querySelectorAll('.ow-cal__ev').length, 5, 'all events visible once expanded');
  r.unmount();
});

test('an expanded cell offers Show less and collapses back', async () => {
  function Host() {
    const [on, setOn] = React.useState(true);
    return h(CalendarCell, { day: 5, events: ev(5), isExpanded: on, onExpand: () => setOn(true), onCollapse: () => setOn(false) });
  }
  const r = render(h(Host));
  assert.equal(r.container.querySelectorAll('.ow-cal__ev').length, 5);
  const less = [...r.container.querySelectorAll('.ow-cal__more')].find((b) => b.textContent === 'Show less');
  assert.ok(less, 'the collapse control renders');
  click(less!);
  await flush();
  assert.equal(r.container.querySelectorAll('.ow-cal__ev').length, 3, 'collapsed back to maxEvents');
  r.unmount();
});

test('events report their index when clicked', async () => {
  const picked: number[] = [];
  const r = render(h(CalendarCell, { day: 5, events: ev(2), onSelectEvent: (i) => picked.push(i) }));
  click(r.container.querySelectorAll('.ow-cal__ev')[1]);
  await flush();
  assert.deepEqual(picked, [1]);
  r.unmount();
});

test('events without a selection handler render as plain text', async () => {
  const r = render(h(CalendarCell, { day: 5, events: ev(2) }));
  assert.equal(r.container.querySelectorAll('button.ow-cal__ev').length, 0);
  assert.equal(r.container.querySelectorAll('.ow-cal__ev').length, 2, 'spans instead of buttons');
  r.unmount();
});

test('today carries an accessible label', async () => {
  const r = render(h(CalendarCell, { day: 9, isToday: true, events: [] }));
  assert.equal(r.container.querySelector('.ow-cal__day')!.getAttribute('aria-label'), 'Today, 9');
  assert.ok(r.container.querySelector('.ow-cal')!.className.includes('is-today'));
  r.unmount();
});
