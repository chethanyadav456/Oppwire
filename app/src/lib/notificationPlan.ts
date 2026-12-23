import type { Post } from '../data/types';

export interface NotifySettings { on: boolean; minPriority: number; leadHours: number }
export interface DueNotification { key: string; title: string; body: string }

export const NOTIFICATION_LIMIT = 3;

/** New high-priority posts and close deadlines, with keys that make each one fire once. */
export function dueNotifications(posts: Post[], cfg: NotifySettings, done: Set<string>, now = Date.now()): DueNotification[] {
  const due: DueNotification[] = [];
  for (const p of posts) {
    if (p.category === 'noise' || p.priority < cfg.minPriority) continue;
    const name = p.title ?? p.summary;
    if (!done.has(p.id)) due.push({ key: p.id, title: `New P${p.priority} from ${p.author}`, body: name });
    const t = p.deadline ? Date.parse(p.deadline) : NaN;
    if (t > now && t - now <= cfg.leadHours * 3_600_000 && !done.has(`${p.id}@${p.deadline}`)) {
      due.push({ key: `${p.id}@${p.deadline}`, title: `${p.deadlineVerb} soon`, body: name });
    }
  }
  return due;
}

/** A source sync can surface hundreds of important listings at once; those become one digest instead of a notification flood. */
export function notificationsToSend(due: DueNotification[], limit = NOTIFICATION_LIMIT): DueNotification[] {
  if (due.length <= limit) return due;
  return [{
    key: 'digest',
    title: `${due.length} important updates in Oppwire`,
    body: `${due[0].body}, plus ${due.length - 1} more`,
  }];
}
