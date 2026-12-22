// Applies the user's preferences to posts. Boost rules run here; the other lists go to the classifier.
import type { BoostRule, Post, Preferences } from '../data/types';
import { until } from './time.ts';

const lower = (s: string) => s.trim().toLowerCase();

function matchesClause(p: Post, clause: string, now: number): boolean {
  if (!clause) return false;
  const quoted = /^"([^"]+)"$/.exec(clause);
  if (quoted) {
    return containsPhrase(p, quoted[1]);
  }
  const field = /^(location|category|author|source) is (.+)$/.exec(clause);
  if (field) {
    const [, name, raw] = field;
    const value = raw.replace(/^"(.*)"$/, '$1');
    if (!value) return false;
    if (name === 'location') return containsPhrase(p, value);
    if (name === 'category') return p.category === value;
    if (name === 'author') return lower(p.author) === value;
    if (name === 'source') return p.source === value;
  }
  const days = /^deadline\s*<\s*(\d+)\s*days?$/.exec(clause);
  if (days) {
    const left = until(p.deadline, now);
    return !!left && left.daysLeft >= 0 && left.daysLeft < Number(days[1]);
  }
  // Posts carry no location field, so "location is X" looks for X in the post, like a plain phrase.
  return clause === '""' ? false : containsPhrase(p, clause);
}

function containsPhrase(p: Post, needle: string): boolean {
  return [p.text, p.mediaText ?? '', p.videoText ?? '', p.location ?? '', ...p.tags].some((s) => s.toLowerCase().includes(needle));
}

export function matchesRule(p: Post, condition: string, now = Date.now()): boolean {
  // Consume complete quotes before looking for the next conjunction.
  const rule = lower(condition);
  let start = 0;
  for (const match of rule.matchAll(/"[^"]*"|\s+and(?:\s+|$)/g)) {
    if (match[0].startsWith('"')) continue;
    if (!matchesClause(p, rule.slice(start, match.index).trim(), now)) return false;
    start = match.index + match[0].length;
  }
  return matchesClause(p, rule.slice(start).trim(), now);
}

export function applyRules(p: Post, rules: BoostRule[], now = Date.now()): Post {
  const hits = rules.filter((r) => !r.disabled && matchesRule(p, r.condition, now));
  if (!hits.length) return p;
  const priority = Math.max(1, Math.min(5, p.priority + hits.reduce((n, r) => n + r.boost, 0))) as Post['priority'];
  const boosts = hits.map((r) => `${r.boost > 0 ? '+' : ''}${r.boost} ${r.condition}`);
  return { ...p, priority, classifier: p.classifier && { ...p.classifier, boosts } };
}

/** The classifier accepts this many interests (UserPrefs max_length); later entries are dropped. */
export const INTEREST_LIMIT = 50;

function mergedInterests(prefs: Preferences): string[] {
  const seen = new Map<string, string>();
  for (const s of [...prefs.keywords, ...prefs.topics, ...prefs.locations, ...prefs.roleTypes]) {
    if (s.trim() && !seen.has(lower(s))) seen.set(lower(s), s.trim());
  }
  return [...seen.values()];
}

export function interestsFrom(prefs: Preferences): string[] {
  return mergedInterests(prefs).slice(0, INTEREST_LIMIT);
}

/** How many distinct interests the user listed, before the classifier cap drops any. */
export function interestTotal(prefs: Preferences): number {
  return mergedInterests(prefs).length;
}
