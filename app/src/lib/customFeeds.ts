import type { CustomFeed, OpportunityKind, Post } from '../data/types';
import type { Category, IconName, Source } from '../ui';

export type CustomRoute = `custom:${string}`;

export const customRoute = (id: string): CustomRoute => `custom:${id}`;
export const customFeedId = (route: string): string | null => (route.startsWith('custom:') ? route.slice('custom:'.length) : null);

export const KIND_NAMES: Record<OpportunityKind, string> = {
  job: 'Jobs',
  internship: 'Internships',
  hackathon: 'Hackathons',
  competition: 'Competitions',
  event: 'Events',
  workshop: 'Workshops',
  quiz: 'Quizzes',
};
export const ALL_KINDS = Object.keys(KIND_NAMES) as OpportunityKind[];

export const FEED_ICONS: { value: IconName; label: string }[] = [
  { value: 'list', label: 'List' },
  { value: 'calendar', label: 'Calendar' },
  { value: 'briefcase', label: 'Briefcase' },
  { value: 'trophy', label: 'Trophy' },
  { value: 'code', label: 'Code' },
  { value: 'graduation-cap', label: 'Graduation cap' },
  { value: 'globe', label: 'Globe' },
  { value: 'map-pin', label: 'Place' },
  { value: 'clock', label: 'Deadline' },
  { value: 'tag', label: 'Tag' },
];

const ICON_VALUES = new Set<string>(FEED_ICONS.map((i) => i.value));
export const feedIcon = (icon: string): IconName => (ICON_VALUES.has(icon) ? icon as IconName : 'list');

export function emptyCustomFeed(): CustomFeed {
  const id = globalThis.crypto?.randomUUID?.() ?? `feed-${Date.now()}`;
  return { id, name: '', icon: 'list', sources: [], categories: [], kinds: [], query: '', has_deadline: false };
}

/* Posts are treated as immutable, so the lowered haystack is built once per object.
   At thousands of listings x several custom feeds, rebuilding it per match is the hot path. */
const TERMS_CACHE = new WeakMap<Post, string>();
function terms(post: Post): string {
  let cached = TERMS_CACHE.get(post);
  if (cached == null) {
    cached = `${post.author} ${post.title ?? ''} ${post.summary} ${post.text} ${post.tags.join(' ')} ${post.location ?? ''} ${post.kind ?? ''}`.toLowerCase();
    TERMS_CACHE.set(post, cached);
  }
  return cached;
}

const KIND_PATTERNS: [OpportunityKind, RegExp][] = [
  ['hackathon', /\bhackathons?\b/],
  ['internship', /\binternships?\b/],
  ['competition', /\b(competitions?|contests?)\b/],
  ['workshop', /\bworkshops?\b/],
  ['quiz', /\b(?:quizzes|quiz)\b/],
  ['job', /\b(jobs?|open role|we(?:'re| are) hiring|hiring)\b/],
  ['event', /\b(events?|meetups?|webinars?|conferences?)\b/],
];

/** Structured listings know their kind exactly. Social posts fall back to explicit words, never the broad category alone. */
export function inferKind(post: Post): OpportunityKind | null {
  if (post.kind) return post.kind;
  const text = terms(post);
  return KIND_PATTERNS.find(([, pattern]) => pattern.test(text))?.[0] ?? null;
}

export const kindMatches = (post: Post, kinds: string[]): boolean => {
  const kind = inferKind(post);
  return !!kind && kinds.includes(kind);
};

/** A dimension left empty means "all" for that dimension, matching the backend contract. */
export function matchesCustomFeed(post: Post, feed: CustomFeed): boolean {
  if (feed.sources.length && !feed.sources.includes(post.source)) return false;
  if (feed.categories.length && !feed.categories.includes(post.category)) return false;
  if (feed.kinds.length && !kindMatches(post, feed.kinds)) return false;
  if (feed.has_deadline && !post.deadline) return false;
  const query = feed.query.trim().toLowerCase();
  return !query || terms(post).includes(query);
}

export const sameStrings = (a: string[], b: string[]) => a.length === b.length && a.every((v) => b.includes(v));
export const sameSources = (a: Source[], b: Source[]) => sameStrings(a, b);
export const sameCategories = (a: Category[], b: Category[]) => sameStrings(a, b);
export const sameKinds = (a: OpportunityKind[], b: OpportunityKind[]) => sameStrings(a, b);
