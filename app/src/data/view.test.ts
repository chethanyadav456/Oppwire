import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Post } from './types';
import { byDeadline, cardProps, detailPost, feedRow } from './view.ts';

const post: Post = {
  id: 'p1', source: 'linkedin', author: 'Example', title: 'Workshop', summary: 'A free workshop', text: 'Full post',
  category: 'event', priority: 3, deadline: '2026-12-18T12:25:00Z', deadlineVerb: 'Starts', location: 'Hyderabad', seenAt: '2026-12-18T10:00:00Z',
  url: null, tags: ['one', 'two', 'three', 'four'], media: [], classifier: null, error: null,
};

test('card and feed carry the same deadline and read state', (t) => {
  t.mock.method(Date, 'now', () => Date.parse('2026-12-18T12:00:00Z'));
  const card = cardProps(post, { saved: true, seen: true });
  const row = feedRow(post, { seen: true });
  assert.deepEqual(card.tags, ['one', 'two', 'three']);
  assert.equal(card.location, 'Hyderabad');
  assert.equal(card.isSaved, true);
  for (const view of [card, row]) {
    assert.equal(view.isNew, false);
    assert.equal(view.minutesLeft, 25);
    assert.equal(view.seenAgo, '2h');
  }
  assert.equal(row.id, post.id);
  assert.equal(cardProps(post).isNew, true);
});

test('a correction does not display confidence in the superseded category', () => {
  const classifier = { provider: 'builtin', model: 'example', confidence: 88, matched: [], boosts: [], taste: 1 };
  const why = detailPost({ ...post, classifier }).why;
  assert.equal(why?.classifier, 'in-house classifier');
  assert.equal(why?.confidence, 88);
  const detail = detailPost({ ...post, classifier: { ...classifier, corrected: true }, mediaStatus: 'failed' }, { notes: 'Review' });
  assert.equal(detail.why?.classifier, 'your correction');
  assert.equal(detail.why?.confidence, undefined);
  assert.equal(detail.why?.model, undefined);
  assert.equal(detail.mediaFailed, true);
  assert.equal(detail.notes, 'Review');
});

test('attention order puts known deadlines first and breaks ties by priority', () => {
  const rows: Post[] = [
    { ...post, id: 'undated', priority: 5, deadline: null },
    { ...post, id: 'later', priority: 5, deadline: '2026-12-20T00:00:00Z' },
    { ...post, id: 'same-low', priority: 1 }, { ...post, id: 'same-high', priority: 4 },
  ];
  assert.deepEqual(rows.sort(byDeadline).map(p => p.id), ['same-high', 'same-low', 'later', 'undated']);
});
