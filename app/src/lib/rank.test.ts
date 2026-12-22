import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { BoostRule, Post } from '../data/types';
import { applyRules, composeCondition, INTEREST_LIMIT, interestsFrom, interestTotal, matchesRule, parseCondition, validateCondition } from './rank.ts';

const now = Date.parse('2026-12-13T12:00:00Z');
const post: Post = {
  id: 'p1', source: 'linkedin', author: 'Acme Labs', summary: '', text: 'Hiring interns in Hyderabad', category: 'opportunity',
  priority: 3, deadline: '2026-12-16T12:00:00Z', deadlineVerb: 'Closes', seenAt: '2026-12-13T10:00:00Z', url: null, tags: ['rust'], media: [],
  classifier: { provider: 'builtin', model: null, confidence: 70, matched: [], boosts: [] }, error: null,
};
const rule = (condition: string, boost: number, disabled = false): BoostRule => ({ id: condition, condition, boost, matches: 0, disabled });

test('each condition form matches, ignoring case', () => {
  for (const c of ['location is hyderabad', 'category is Opportunity', 'author is acme labs', 'source is LinkedIn', 'deadline < 7 days', 'interns', 'Rust']) {
    assert.equal(matchesRule(post, c, now), true, c);
  }
});

test('conditions that should not match', () => {
  for (const c of ['location is Pune', 'category is Event', 'author is acme', 'deadline < 3 days', '', '   ', 'interns and ']) {
    assert.equal(matchesRule(post, c, now), false, c);
  }
});

test('a past or missing deadline never satisfies "deadline <"', () => {
  assert.equal(matchesRule({ ...post, deadline: '2026-12-01T00:00:00Z' }, 'deadline < 7 days', now), false);
  assert.equal(matchesRule({ ...post, deadline: null }, 'deadline < 7 days', now), false);
});

test('clauses joined by "and" must all match', () => {
  assert.equal(matchesRule(post, 'category is Opportunity and deadline < 7 days', now), true);
  assert.equal(matchesRule(post, 'category is Event and deadline < 7 days', now), false);
});

test('applyRules adds matching boosts, clamps to 1..5 and records why', () => {
  const up = applyRules(post, [rule('interns', 2), rule('rust', 2), rule('Pune', -3), rule('hiring', 3, true)], now);
  assert.equal(up.priority, 5);
  assert.deepEqual(up.classifier?.boosts, ['+2 interns', '+2 rust']);
  assert.equal(applyRules(post, [rule('interns', -3)], now).priority, 1);
});

test('applyRules leaves an unmatched post untouched and tolerates no classifier', () => {
  assert.equal(applyRules(post, [rule('Pune', 1)], now), post);
  assert.equal(applyRules({ ...post, classifier: null }, [rule('interns', 1)], now).priority, 4);
});

test('interestsFrom merges the four lists, drops blanks and duplicates, keywords first, capped at the limit', () => {
  const base = { keywords: ['grant', 'Rust'], topics: ['rust', ' '], locations: ['Remote'], roleTypes: ['Intern'], blockedAuthors: [], blockedKeywords: [] };
  assert.deepEqual(interestsFrom(base), ['grant', 'Rust', 'Remote', 'Intern']);
  assert.equal(interestsFrom({ ...base, topics: Array.from({ length: 30 }, (_, i) => `t${i}`) }).length, 34);
  const over = { ...base, topics: Array.from({ length: INTEREST_LIMIT + 10 }, (_, i) => `t${i}`) };
  assert.equal(interestsFrom(over).length, INTEREST_LIMIT);
  assert.equal(interestTotal(over), INTEREST_LIMIT + 14);
});

test('parseCondition and composeCondition round-trip rule text', () => {
  for (const c of ['hackathon', 'location is hyderabad', 'category is opportunity and deadline < 7 days', '"machine learning" and rust', 'author is growth.daily']) {
    const parsed = parseCondition(c);
    assert.ok(parsed, c);
    assert.equal(validateCondition(composeCondition(parsed)), null);
  }
  assert.deepEqual(parseCondition('location is hyderabad'), [{ field: 'location', value: 'hyderabad' }]);
  assert.equal(composeCondition([{ field: 'phrase', value: 'growth and seo' }]), '"growth and seo"');
  assert.equal(parseCondition('category is wizard'), null);
  assert.equal(parseCondition('deadline < 7 days')?.[0].field, 'deadline');
});

test('validateCondition catches broken clauses', () => {
  assert.equal(validateCondition('rust'), null);
  assert.match(validateCondition('category is wizard') ?? '', /category/);
  assert.match(validateCondition('location is') ?? '', /needs a value/);
  assert.match(validateCondition('deadline < someday') ?? '', /deadline/i);
  assert.equal(validateCondition(''), 'The condition is empty.');
});

test('boost rules search the text read from videos', () => {
  assert.equal(matchesRule({ ...post, videoText: 'Venue: T-Hub' }, 't-hub', now), true);
});

test('boost rules search the text read from images', () => {
  assert.equal(matchesRule({ ...post, mediaText: 'Venue: T-Hub' }, 't-hub', now), true);
});

test('quoted phrases keep internal conjunctions and still combine with clauses', () => {
  const exact = { ...post, text: 'Research and Development roles' };
  const split = { ...post, text: 'Research', tags: ['development'] };
  assert.equal(matchesRule(exact, '"research and development" and category is opportunity'), true);
  assert.equal(matchesRule(exact, 'category is opportunity and "research and development"'), true);
  assert.equal(matchesRule(split, '"research and development"'), false);
  assert.equal(matchesRule(split, 'research and development'), true);
  assert.equal(matchesRule(exact, '""'), false);
  assert.equal(matchesRule({ ...post, author: 'A and B' }, 'author is "A and B"'), true);
});
