import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parsePrefsBackup, prefsBackupToJSON } from './prefsBackup.ts';

const prefs = { keywords: ['rust'], topics: ['devtools'], locations: ['hyderabad'], roleTypes: ['intern'], blockedAuthors: ['spammy'], blockedKeywords: ['crypto'] };
const rules = [{ id: 'r1', condition: 'location is Hyderabad', boost: 1, matches: 7, disabled: false }];

const roundTrip = () => parsePrefsBackup(prefsBackupToJSON(prefs, rules));
const backup = (over: object) => JSON.stringify({ version: 1, exportedAt: 'x', prefs, rules, ...over });

test('a backup round-trips through export and import', () => {
  const out = roundTrip();
  assert.ok(out.ok);
  if (out.ok) {
    assert.deepEqual(out.prefs, prefs);
    assert.deepEqual(out.rules.map(({ id, condition, boost, disabled }) => ({ id, condition, boost, disabled })), [{ id: 'r1', condition: 'location is Hyderabad', boost: 1, disabled: false }]);
  }
});

test('rejects non-json, wrong version and missing keys', () => {
  assert.deepEqual(parsePrefsBackup('not json').ok, false);
  assert.equal(parsePrefsBackup('{"version": 99}').ok, false);
  assert.equal(parsePrefsBackup(backup({ prefs: { keywords: [] } })).ok, false);
  assert.match(parsePrefsBackup('42').ok === false && (parsePrefsBackup('42') as { error: string }).error || '', /backup/);
});

test('rejects oversized lists and non-string entries', () => {
  const big = { ...prefs, keywords: Array.from({ length: 201 }, (_, i) => `k${i}`) };
  assert.equal(parsePrefsBackup(backup({ prefs: big })).ok, false);
  assert.equal(parsePrefsBackup(backup({ prefs: { ...prefs, topics: [1] } })).ok, false);
});

test('rejects broken rules with a useful error', () => {
  const bad = (rule: object) => parsePrefsBackup(backup({ rules: [{ id: 'r', boost: 1, disabled: false, matches: 0, ...rule }] }));
  assert.equal(bad({ condition: '' }).ok, false);
  assert.equal(bad({ condition: 'category is wizard' }).ok, false);
  assert.equal(bad({ condition: 'deadline < someday' }).ok, false);
  assert.equal(bad({ condition: 'location is ' }).ok, false);
  const out = bad({ condition: 'source is x' });
  assert.ok(out.ok, 'source is x is valid: x is a source');
  assert.equal(bad({ condition: 'rust', boost: 9 }).ok, false);
});

test('accepts phrases, quoted phrases and joined clauses', () => {
  const ok = (condition: string) => parsePrefsBackup(backup({ rules: [{ id: 'r', condition, boost: 1, disabled: false, matches: 0 }] }));
  assert.ok(ok('hackathon').ok);
  assert.ok(ok('"machine learning" and deadline < 7 days').ok);
  assert.ok(ok('category is Opportunity and location is Remote').ok, 'capital values pass since rules lowercase');
});

test('rule ids regenerate when missing and matches reset', () => {
  const out = parsePrefsBackup(backup({ rules: [{ condition: 'rust', boost: 2, disabled: true }] }));
  assert.ok(out.ok);
  if (out.ok) {
    assert.ok(out.rules[0].id);
    assert.equal(out.rules[0].matches, 0);
    assert.equal(out.rules[0].disabled, true);
  }
});
