import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { CustomFeed, Post } from '../data/types';
import { customFeedId, customRoute, matchesCustomFeed } from './customFeeds.ts';

const post: Post = {
  id: 'p1', source: 'devfolio', kind: 'hackathon', author: 'Devfolio', summary: 'AI hackathon', text: 'Build agents in Bengaluru',
  category: 'opportunity', priority: 4, deadline: '2027-01-01T00:00:00Z', deadlineVerb: 'Closes', seenAt: '2026-12-01T00:00:00Z',
  url: null, tags: ['ai'], media: [], classifier: null, error: null,
};
const feed = (patch: Partial<CustomFeed>): CustomFeed => ({ id: 'f', name: 'Feed', icon: 'list', sources: [], categories: [], kinds: [], query: '', has_deadline: false, ...patch });

test('custom routes round-trip and reject built-in routes', () => {
  assert.equal(customRoute('hackathons'), 'custom:hackathons');
  assert.equal(customFeedId('custom:hackathons'), 'hackathons');
  assert.equal(customFeedId('feed'), null);
});

test('empty dimensions match every post', () => {
  assert.equal(matchesCustomFeed(post, feed({})), true);
});

test('each custom feed dimension narrows the match', () => {
  assert.equal(matchesCustomFeed(post, feed({ sources: ['devfolio'] })), true);
  assert.equal(matchesCustomFeed(post, feed({ sources: ['unstop'] })), false);
  assert.equal(matchesCustomFeed(post, feed({ categories: ['opportunity'] })), true);
  assert.equal(matchesCustomFeed(post, feed({ categories: ['event'] })), false);
  assert.equal(matchesCustomFeed(post, feed({ kinds: ['hackathon'] })), true);
  assert.equal(matchesCustomFeed(post, feed({ kinds: ['event'] })), false);
  assert.equal(matchesCustomFeed({ ...post, kind: null }, feed({ kinds: ['hackathon'] })), true);
  assert.equal(matchesCustomFeed({ ...post, kind: null, summary: 'A meetup', text: 'Join us' }, feed({ kinds: ['event'] })), true);
  assert.equal(matchesCustomFeed({ ...post, kind: null, summary: 'A role', text: 'We are hiring' }, feed({ kinds: ['job'] })), true);
  assert.equal(matchesCustomFeed({ ...post, kind: null, summary: 'General news', text: 'A release' }, feed({ kinds: ['job'] })), false);
  assert.equal(matchesCustomFeed(post, feed({ has_deadline: true })), true);
  assert.equal(matchesCustomFeed({ ...post, deadline: null }, feed({ has_deadline: true })), false);
  assert.equal(matchesCustomFeed(post, feed({ query: 'agents' })), true);
  assert.equal(matchesCustomFeed(post, feed({ query: 'rust' })), false);
});
