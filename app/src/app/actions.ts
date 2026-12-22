import { openUrl } from '@tauri-apps/plugin-opener';
import { inTauri } from '../data/backend';
import { useStore } from '../data/store';
import type { Post } from '../data/types';
import { useSelection } from './selection';

export const safeHttp = (u: string | null): string | null => (u && /^https?:\/\//i.test(u) ? u : null);

/** Opens in the default browser through the Tauri opener plugin. Only http(s) URLs: scraped URLs are untrusted. */
export async function openOriginal(url: string | null) {
  const u = safeHttp(url);
  if (!u) return;
  if (inTauri()) await openUrl(u); else window.open(u, '_blank', 'noopener,noreferrer');
}

export function usePostActions() {
  const { setFlag, flags, toast } = useStore();
  const { closeDetail, selectedId } = useSelection();
  return {
    save: (p: Post) => { const on = !flags[p.id]?.saved; setFlag(p.id, { saved: on }); toast({ title: on ? 'Saved' : 'Removed from saved', tone: 'neutral' }); },
    dismiss: (p: Post) => {
      setFlag(p.id, { dismissed: true });
      if (selectedId === p.id) closeDetail();
      toast({ title: 'Post dismissed', undo: () => setFlag(p.id, { dismissed: false }) });
    },
    done: (p: Post) => { setFlag(p.id, { done: true }); if (selectedId === p.id) closeDetail(); toast({ title: 'Marked done', tone: 'ok', undo: () => setFlag(p.id, { done: false }) }); },
    restore: (p: Post) => { setFlag(p.id, { dismissed: false }); toast({ title: 'Post restored', tone: 'ok' }); },
    bulk: (ids: string[], op: 'done' | 'dismiss' | 'save' | 'unsave') => {
      const key = op === 'done' ? 'done' : op === 'dismiss' ? 'dismissed' : 'saved';
      const on = op !== 'unsave';
      const before = ids.map((id) => [id, flags[id]?.[key]] as const);
      ids.forEach((id) => setFlag(id, { [key]: on }));
      const what = op === 'done' ? 'marked done' : op === 'dismiss' ? 'dismissed' : op === 'save' ? 'saved' : 'unsaved';
      toast({ title: `${ids.length} ${ids.length === 1 ? 'post' : 'posts'} ${what}`, tone: 'ok', undo: () => before.forEach(([id, v]) => setFlag(id, { [key]: v })) });
    },
    open: (p: Post) => { setFlag(p.id, { seen: true }); void openOriginal(p.url); },
  };
}
