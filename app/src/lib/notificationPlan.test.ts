import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Post } from '../data/types';
import { dueNotifications, notificationsToSend } from './notificationPlan.ts';

const cfg = { on: true, minPriority: 4, leadHours: 24 };
const post = (id: string, patch: Partial<Post> = {}): Post => ({
  id, source: 'unstop', kind: 'job', author: 'Acme', summary: `Role ${id}`, text: 'Role',
  category: 'opportunity', priority: 4, deadline: null, deadlineVerb: 'Closes', seenAt: '2026-12-01T00:00:00Z',
  url: null, tags: [], media: [], classifier: null, error: null, ...patch,
});

test('due notifications cover new important posts and near deadlines once', () => {
  const now = Date.parse('2026-12-20T00:00:00Z');
  const soon = post('soon', { deadline: '2026-12-20T12:00:00Z' });
  const later = post('later', { deadline: '2026-12-25T00:00:00Z' });
  const low = post('low', { priority: 2 });
  const due = dueNotifications([soon, later, low], cfg, new Set(['soon']), now);
  assert.deepEqual(due.map((d) => d.key), ['soon@2026-12-20T12:00:00Z', 'later']);
});

test('large sync batches collapse into one digest', () => {
  const due = Array.from({ length: 20 }, (_, i) => ({ key: `p${i}`, title: `New ${i}`, body: `Role ${i}` }));
  const send = notificationsToSend(due);
  assert.equal(send.length, 1);
  assert.equal(send[0].title, '20 important updates in Oppwire');
  assert.match(send[0].body, /Role 0/);
  assert.equal(notificationsToSend(due.slice(0, 3)).length, 3);
});
