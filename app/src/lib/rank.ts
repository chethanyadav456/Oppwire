// Applies the user's preferences to posts. Boost rules run here; the other lists go to the classifier.
import type { BoostRule, Post, Preferences } from '../data/types';
import { until } from './time.ts';
import { ALL_SOURCES } from './sources.ts';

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

const CATEGORIES = ['opportunity', 'event', 'concept', 'news', 'noise'];
const SOURCES = ALL_SOURCES.map((s) => String(s));

function clauseError(clause: string): string | null {
  if (!clause) return 'Empty clause. Remove the extra "and".';
  if (/^"([^"]+)"$/.test(clause)) return null; // quoted phrase
  if (clause.startsWith('"') || clause.endsWith('"')) return `Unbalanced quotes in ${clause}.`;
  const field = /^(location|category|author|source) is(?:$|\s+(.*)$)/.exec(clause);
  if (field) {
    const [, name, value] = field;
    if (!value?.trim()) return `"${name} is" needs a value.`;
    if (name === 'category' && !CATEGORIES.includes(value)) return `Unknown category "${value}". Use ${CATEGORIES.join(', ')}.`;
    if (name === 'source' && !SOURCES.includes(value)) return `Unknown source "${value}". Use ${SOURCES.join(', ')}.`;
    return null;
  }
  if (/^deadline\s*</.test(clause)) {
    if (!/^deadline\s*<\s*\d+\s*days?$/.test(clause)) return `Deadline clauses look like "deadline < 7 days".`;
    const n = Number(/(\d+)/.exec(clause)?.[1]);
    if (n < 1) return 'The deadline window must be at least 1 day.';
    return null;
  }
  return null; // anything else is a plain phrase
}

/** Splits on the joining "and" the way matchesRule does, respecting quoted phrases. */
function clauses(condition: string): string[] {
  const rule = condition.trim().toLowerCase();
  const out: string[] = [];
  let start = 0;
  for (const match of rule.matchAll(/"[^"]*"|\s+and(?:\s+|$)/g)) {
    if (match[0].startsWith('"')) continue;
    out.push(rule.slice(start, match.index).trim());
    start = match.index + match[0].length;
  }
  out.push(rule.slice(start).trim());
  return out;
}

export interface Clause { field: 'phrase' | 'location' | 'category' | 'author' | 'source' | 'deadline'; value: string }

/** Structured clauses for the condition builder, or null when the text has a clause the builder cannot represent. */
export function parseCondition(condition: string): Clause[] | null {
  if (!condition.trim()) return [];
  const out: Clause[] = [];
  for (const clause of clauses(condition)) {
    if (!clause) return null;
    const quoted = /^"([^"]+)"$/.exec(clause);
    if (quoted) { out.push({ field: 'phrase', value: quoted[1] }); continue; }
    const field = /^(location|category|author|source) is (.+)$/.exec(clause);
    if (field) {
      if (field[1] === 'category' && !CATEGORIES.includes(field[2])) return null;
      if (field[1] === 'source' && !SOURCES.includes(field[2])) return null;
      out.push({ field: field[1] as Clause['field'], value: field[2] });
      continue;
    }
    const days = /^deadline\s*<\s*(\d+)\s*days?$/.exec(clause);
    if (days) { out.push({ field: 'deadline', value: days[1] }); continue; }
    if (clause.includes('"')) return null; // a quote the grammar cannot round-trip
    out.push({ field: 'phrase', value: clause });
  }
  return out;
}

/** The builder's clauses as rule text. Multiword phrases are quoted when they would split on the joining "and". */
export function composeCondition(parts: Clause[]): string {
  return parts.filter((c) => c.value.trim()).map((c) => {
    const value = c.value.trim().replace(/"/g, '');
    if (c.field === 'deadline') return `deadline < ${value} days`;
    if (c.field === 'phrase') return /\band\b/i.test(value) ? `"${value}"` : value;
    return `${c.field} is ${value}`;
  }).join(' and ');
}

/** Null when every clause of the condition is valid boost-rule syntax, otherwise the first problem. */
export function validateCondition(condition: string): string | null {
  if (!condition.trim()) return 'The condition is empty.';
  for (const clause of clauses(condition)) {
    const err = clauseError(clause);
    if (err) return err;
  }
  return null;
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
