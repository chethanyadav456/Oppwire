import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../data/store';
import { searchPosts } from '../data/backend';
import type { Post } from '../data/types';

/** True only after `loading` has lasted `ms`, so fast loads never flash a skeleton. */
export function useDelayed(loading: boolean, ms = 300): boolean {
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!loading) { setShow(false); return; }
    const t = setTimeout(() => setShow(true), ms);
    return () => clearTimeout(t);
  }, [loading, ms]);
  return show;
}

/** Filters out posts from blocked authors, blocked keywords and disabled sources, the same rules the store pipeline applies. */
export function useBlockFilter(): (posts: Post[]) => Post[] {
  const { prefs, sources, mode } = useStore();
  return useMemo(() => {
    const authors = new Set(prefs.blockedAuthors.map((a) => a.toLowerCase()));
    const words = prefs.blockedKeywords.map((w) => w.toLowerCase());
    const off = new Set(mode === 'live' ? sources.filter((s) => !s.enabled).map((s) => s.source) : []);
    return (posts: Post[]) => posts.filter((p) => !off.has(p.source) && !authors.has(p.author.toLowerCase()) && !words.some((w) => p.text.toLowerCase().includes(w)));
  }, [prefs, sources, mode]);
}

/** Posts the user has not dismissed or blocked. `open` also drops the ones marked done, `dismissed` keeps the rest for review. */
export function useVisiblePosts(): { all: Post[]; open: Post[]; dismissed: Post[] } {
  const { posts, flags } = useStore();
  const unblocked = useBlockFilter();
  return useMemo(() => {
    const base = unblocked(posts);
    const all = base.filter((p) => !flags[p.id]?.dismissed);
    return { all, open: all.filter((p) => !flags[p.id]?.done), dismissed: base.filter((p) => flags[p.id]?.dismissed) };
  }, [posts, flags, unblocked]);
}

/** Debounced server-side search, so a query can find posts older than the in-memory window of newest 2000.
 *  Returns null while inactive or in flight, the hits once they land. Live mode only; mock mode has no backend. */
export function useServerSearch(needle: string): Post[] | null {
  const { mode } = useStore();
  const [result, setResult] = useState<{ q: string; posts: Post[] } | null>(null);
  useEffect(() => {
    const q = needle.trim();
    if (mode !== 'live' || q.length < 2) { setResult(null); return; }
    let stale = false;
    const t = setTimeout(() => {
      searchPosts(q)
        .then((posts) => { if (!stale) setResult({ q, posts }); })
        .catch(() => { if (!stale) setResult(null); });
    }, 300);
    return () => { stale = true; clearTimeout(t); };
  }, [needle, mode]);
  return result && result.q === needle.trim() ? result.posts : null;
}
