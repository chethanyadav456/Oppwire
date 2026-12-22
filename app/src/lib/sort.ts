import type { Post } from '../data/types';

export type SortBy = 'priority' | 'deadline' | 'seen' | 'category';
export type SortDir = 'asc' | 'desc';
export interface SortState { by: SortBy; dir: SortDir }

/** What picking a column in the selector means before any header flips it. */
export const SORTS: { value: SortBy; label: string; dir: SortDir }[] = [
  { value: 'priority', label: 'Priority + deadline', dir: 'desc' },
  { value: 'seen', label: 'Newest seen', dir: 'desc' },
  { value: 'deadline', label: 'Soonest deadline', dir: 'asc' },
  { value: 'category', label: 'Category', dir: 'asc' },
];

export const DEFAULT_SORT: SortState = { by: 'priority', dir: 'desc' }; // the FeedTable spec: priority, then deadline

export function isSortState(v: unknown): v is SortState {
  const s = v as SortState;
  return !!s && SORTS.some((o) => o.value === s.by) && (s.dir === 'asc' || s.dir === 'desc');
}

const deadlineMs = (p: Post): number => (p.deadline ? Date.parse(p.deadline) : Infinity); // no deadline is never urgent

/** Orders posts by `by`/`dir`, then always: priority high to low, soonest deadline (missing last), newest seen. */
export function comparePosts(by: SortBy, dir: SortDir, a: Post, b: Post): number {
  const sign = dir === 'asc' ? 1 : -1;
  let primary: number;
  if (by === 'priority') primary = a.priority - b.priority;
  else if (by === 'deadline') primary = deadlineMs(a) - deadlineMs(b);
  else if (by === 'seen') primary = Date.parse(a.seenAt) - Date.parse(b.seenAt);
  else primary = a.category.localeCompare(b.category);
  // A null deadline stays last in both directions: flipping never makes a deadlinless post look urgent.
  if (by === 'deadline' && a.deadline == null && b.deadline == null) primary = 0;
  else if (by === 'deadline' && a.deadline == null) return 1;
  else if (by === 'deadline' && b.deadline == null) return -1;
  return primary * sign || b.priority - a.priority || deadlineMs(a) - deadlineMs(b) || Date.parse(b.seenAt) - Date.parse(a.seenAt) || a.id.localeCompare(b.id);
}
