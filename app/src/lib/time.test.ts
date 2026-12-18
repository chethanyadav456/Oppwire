import assert from 'node:assert/strict';
import { test } from 'node:test';
import { relAgo, until } from './time.ts';

const now = Date.parse('2026-12-12T12:00:00Z');

test('relAgo uses minutes, hours then days', () => {
  assert.equal(relAgo('2026-12-12T11:30:00Z', now), '30m');
  assert.equal(relAgo('2026-12-12T10:00:00Z', now), '2h');
  assert.equal(relAgo('2026-12-09T12:00:00Z', now), '3d');
});

test('until splits days and hours, exposes minutes under an hour, and flags past deadlines', () => {
  assert.deepEqual(until('2026-12-15T15:00:00Z', now), { daysLeft: 3, hoursLeft: 3 });
  assert.deepEqual(until('2026-12-12T17:00:00Z', now), { daysLeft: 0, hoursLeft: 5 });
  assert.deepEqual(until('2026-12-12T13:00:00Z', now), { daysLeft: 0, hoursLeft: 1 });
  assert.deepEqual(until('2026-12-12T12:30:00Z', now), { daysLeft: 0, hoursLeft: 0, minutesLeft: 30 });
  assert.deepEqual(until('2026-12-12T12:00:20Z', now), { daysLeft: 0, hoursLeft: 0, minutesLeft: 1 });
  assert.deepEqual(until('2026-12-11T12:00:00Z', now), { daysLeft: -1, hoursLeft: 0 });
  assert.equal(until(null, now), null);
});
