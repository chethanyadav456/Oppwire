import type { DetailPost, FeedRow, PostCardProps } from '../ui';
import type { Post, PostFlags } from './types';
import { absDate, relAgo, until } from '../lib/time.ts';

const left = (p: Post) => until(p.deadline) ?? undefined;

export function cardProps(p: Post, f: PostFlags = {/* empty */}): Omit<PostCardProps, 'onSelect' | 'onOpen' | 'onSave' | 'onDismiss' | 'onDone' | 'onUndo'> {
  const d = left(p);
  return {
    source: p.source, author: p.author, seenAgo: relAgo(p.seenAt), title: p.title, summary: p.summary, category: p.category, priority: p.priority,
    daysLeft: d?.daysLeft, hoursLeft: d?.hoursLeft, minutesLeft: d?.minutesLeft, deadlineVerb: p.deadlineVerb, location: p.location, tags: p.tags.slice(0, 3), isNew: !f.seen, isSaved: !!f.saved,
  };
}

export function feedRow(p: Post, f: PostFlags = {/* empty */}): FeedRow {
  const d = left(p);
  return { id: p.id, source: p.source, author: p.author, summary: p.summary, category: p.category, priority: p.priority, daysLeft: d?.daysLeft, hoursLeft: d?.hoursLeft, minutesLeft: d?.minutesLeft, deadlineVerb: p.deadlineVerb, seenAgo: relAgo(p.seenAt), isNew: !f.seen, dismissed: !!f.dismissed };
}

export function detailPost(p: Post, f: PostFlags = {/* empty */}): DetailPost {
  const d = left(p);
  const c = p.classifier;
  return {
    source: p.source, author: p.author, seenAgo: relAgo(p.seenAt), title: p.title, summary: p.summary, category: p.category, priority: p.priority,
    daysLeft: d?.daysLeft, hoursLeft: d?.hoursLeft, minutesLeft: d?.minutesLeft, deadlineVerb: p.deadlineVerb, location: p.location, isSaved: !!f.saved, date: p.deadline ? absDate(p.deadline) : undefined,
    original: p.text, url: p.url, mediaText: p.mediaText || undefined, mediaFailed: p.mediaStatus === 'failed', videoText: p.videoText || undefined, videoFrom: p.videoSource ?? undefined, videoFailed: p.videoStatus === 'failed', media: p.media.length ? p.media : undefined, notes: f.notes,
    why: c ? {
      matched: c.matched, boosts: c.boosts, taste: c.taste,
      // A corrected category is the user's call: the model and its confidence no longer describe it.
      classifier: c.corrected ? 'your correction' : c.provider === 'builtin' ? 'in-house classifier' : c.provider,
      model: c.corrected ? undefined : c.model ?? undefined, confidence: c.corrected ? undefined : c.confidence ?? undefined,
    } : undefined,
  };
}

/** Today's "Needs attention": soonest deadline first, then priority. */
export const byDeadline = (a: Post, b: Post): number => {
  const da = a.deadline ? Date.parse(a.deadline) : Infinity;
  const db = b.deadline ? Date.parse(b.deadline) : Infinity;
  return da - db || b.priority - a.priority;
};
