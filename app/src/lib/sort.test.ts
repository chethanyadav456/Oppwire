import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Post } from '../data/types.ts';
import { comparePosts, isSortState } from './sort.ts';

function post(over: Partial<Post>): Post {
  return {
    id: 'x', source: 'x', author: 'a', summary: 's', text: 't', category: 'news', priority: 3,
    deadline: null, deadlineVerb: 'Closes', seenAt: '2026-12-01T00:00:00Z', url: null, tags: [], media: [], classifier: null, error: null,
    ...over,
  };
}

const ids = (by: 'priority' | 'deadline' | 'seen' | 'category', dir: 'asc' | 'desc', posts: Post[]) =>
  [...posts].sort((a, b) => comparePosts(by, dir, a, b)).map((p) => p.id);

test('priority sorts high first and breaks ties by soonest deadline', () => {
  const posts = [
    post({ id: 'low', priority: 2, deadline: '2026-12-05T00:00:00Z' }),
    post({ id: 'late', priority: 4, deadline: '2026-12-20T00:00:00Z' }),
    post({ id: 'soon', priority: 4, deadline: '2026-12-10T00:00:00Z' }),
  ];
  assert.deepEqual(ids('priority', 'desc', posts), ['soon', 'late', 'low']);
  assert.deepEqual(ids('priority', 'asc', posts), ['low', 'soon', 'late']);
});

test('deadline sort keeps missing deadlines last in both directions', () => {
  const posts = [
    post({ id: 'none', deadline: null, priority: 5 }),
    post({ id: 'soon', deadline: '2026-12-10T00:00:00Z' }),
    post({ id: 'late', deadline: '2026-12-20T00:00:00Z' }),
  ];
  assert.deepEqual(ids('deadline', 'asc', posts), ['soon', 'late', 'none']);
  assert.deepEqual(ids('deadline', 'desc', posts), ['late', 'soon', 'none']);
});

test('seen sorts newest first by default and flips', () => {
  const posts = [
    post({ id: 'old', seenAt: '2026-11-01T00:00:00Z' }),
    post({ id: 'new', seenAt: '2026-12-20T00:00:00Z' }),
    post({ id: 'mid', seenAt: '2026-12-01T00:00:00Z' }),
  ];
  assert.deepEqual(ids('seen', 'desc', posts), ['new', 'mid', 'old']);
  assert.deepEqual(ids('seen', 'asc', posts), ['old', 'mid', 'new']);
});

test('category sorts alphabetically and ties fall to priority', () => {
  const posts = [
    post({ id: 'news', category: 'news', priority: 5 }),
    post({ id: 'concept', category: 'concept', priority: 1 }),
    post({ id: 'event-high', category: 'event', priority: 5 }),
    post({ id: 'event-low', category: 'event', priority: 2 }),
  ];
  assert.deepEqual(ids('category', 'asc', posts), ['concept', 'event-high', 'event-low', 'news']);
});

test('full ties end at newest seen, then id for a stable order', () => {
  const posts = [
    post({ id: 'b', seenAt: '2026-12-01T00:00:00Z' }),
    post({ id: 'a', seenAt: '2026-12-01T00:00:00Z' }),
    post({ id: 'c', seenAt: '2026-12-02T00:00:00Z' }),
  ];
  assert.deepEqual(ids('priority', 'desc', posts), ['c', 'a', 'b']);
});

test('isSortState rejects junk stored in settings', () => {
  assert.equal(isSortState({ by: 'priority', dir: 'desc' }), true);
  assert.equal(isSortState({ by: 'bogus', dir: 'desc' }), false);
  assert.equal(isSortState({ by: 'seen', dir: 'sideways' }), false);
  assert.equal(isSortState(null), false);
  assert.equal(isSortState('priority'), false);
});
