import { useMemo, useState } from 'react';
import { useStore } from '../data/store';
import type { Category, Source } from '../data/types';
import { until } from '../lib/time';
import { getSetting, setSetting } from '../lib/settings';
import { Button, EmptyState, FilterChip, Select, SegmentedControl, Skeleton, SourceGlyph, TextField } from '../ui';
import { useDelayed, useVisiblePosts } from '../app/hooks';
import { PostCards, PostTable } from '../app/PostViews';
import { useListIds } from '../app/selection';

const SOURCES: Source[] = ['linkedin', 'x', 'instagram', 'youtube'];
const NAMES: Record<Source, string> = { linkedin: 'LinkedIn', x: 'X', instagram: 'Instagram', youtube: 'YouTube' };
const CATEGORIES: Category[] = ['opportunity', 'event', 'concept', 'news', 'noise'];
const DAY = 86_400_000;
const DATES = [{ value: 'day', label: 'Last 24 hours' }, { value: 'week', label: 'Last 7 days' }, { value: 'month', label: 'Last 30 days' }];
const RANGE: Record<string, number> = { day: DAY, week: 7 * DAY, month: 30 * DAY };

type View = 'list' | 'table';

export function Feed({ isSavedOnly: savedOnly }: { isSavedOnly?: boolean }) {
  const key = savedOnly ? 'saved' : 'feed';
  const { all } = useVisiblePosts();
  const { flags, postsLoading } = useStore();
  const skeleton = useDelayed(postsLoading);
  const [view, setView] = useState<View>(() => getSetting<View>(`view.${key}`, 'list'));
  const [q, setQ] = useState('');
  const [src, setSrc] = useState<string[]>([]);
  const [cat, setCat] = useState<string[]>([]);
  const [prio, setPrio] = useState<string[]>([]);
  const [date, setDate] = useState<string[]>([]);
  const [hasDeadline, setHasDeadline] = useState(false);
  const [saved, setSaved] = useState(false);

  const posts = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return all.filter((p) => {
      if (savedOnly && !flags[p.id]?.saved) return false;
      if (saved && !flags[p.id]?.saved) return false;
      if (hasDeadline && !p.deadline) return false;
      if (src.length && !src.includes(p.source)) return false;
      if (cat.length && !cat.includes(p.category)) return false;
      if (prio.length && p.priority < Number(prio[0])) return false;
      if (date.length && Date.now() - Date.parse(p.seenAt) > RANGE[date[0]]) return false;
      return !needle || `${p.author} ${p.title ?? ''} ${p.summary}`.toLowerCase().includes(needle);
    }).sort((a, b) => Date.parse(b.seenAt) - Date.parse(a.seenAt));
  }, [all, flags, savedOnly, saved, hasDeadline, src, cat, prio, date, q]);

  useListIds(posts.map((p) => p.id));
  const filtered = !!q || src.length > 0 || cat.length > 0 || prio.length > 0 || date.length > 0 || hasDeadline || saved;
  const clear = () => { setQ(''); setSrc([]); setCat([]); setPrio([]); setDate([]); setHasDeadline(false); setSaved(false); };
  const changeView = (v: string) => { setView(v as View); setSetting(`view.${key}`, v); };
  const upcoming = posts.filter((p) => p.deadline && (until(p.deadline)?.daysLeft ?? -1) >= 0).length;

  return (
    <div className="screen">
      <div className="screen__head">
        <h1 className="title-lg">{savedOnly ? 'Saved' : 'Feed'}</h1>
        <span className="mono-sm">{posts.length}</span>
        {upcoming ? <span className="screen__sub body-sm">{upcoming} with a deadline</span> : null}
        <span className="spacer" />
        <SegmentedControl label="View" size="sm" value={view} onChange={changeView} options={[{ value: 'list', icon: 'list', title: 'List view' }, { value: 'table', icon: 'table-2', title: 'Table view' }]} />
      </div>
      <div className="filters" role="search" aria-label="Filter posts">
        <TextField aria-label="Search posts" placeholder="Search posts and authors" value={q} onChange={(e) => setQ(e.target.value)} />
        <Select label="Source" icon="globe" isMultiple selected={src} onChange={setSrc} options={SOURCES.map((s) => ({ value: s, label: NAMES[s], leading: <SourceGlyph source={s} /> }))} />
        <Select label="Category" icon="tag" isMultiple selected={cat} onChange={setCat} options={CATEGORIES.map((c) => ({ value: c, label: c[0].toUpperCase() + c.slice(1) }))} />
        <Select label="Priority" icon="trending-up" selected={prio} onChange={setPrio} options={[2, 3, 4, 5].map((n) => ({ value: String(n), label: `P${n} and above` }))} />
        <Select label="Date" icon="calendar" selected={date} onChange={setDate} options={DATES} />
        <FilterChip icon="clock" isPressed={hasDeadline} onChange={setHasDeadline}>Has deadline</FilterChip>
        {savedOnly ? null : <FilterChip icon="bookmark" isPressed={saved} onChange={setSaved}>Saved</FilterChip>}
        {filtered ? <Button variant="ghost" size="sm" onClick={clear}>Clear</Button> : null}
      </div>
      {postsLoading ? (skeleton ? <Skeleton kind={view === 'table' ? 'row' : 'card'} count={view === 'table' ? 6 : 3} /> : null)
        : !posts.length ? (
          <EmptyState icon={savedOnly ? 'bookmark' : 'inbox'} title={filtered ? 'No posts match these filters' : savedOnly ? 'Nothing saved yet' : 'No posts yet'}
            action={filtered ? <Button onClick={clear}>Clear filters</Button> : undefined}>
            {filtered ? 'Try a wider date range or fewer filters.' : savedOnly ? 'Press s on a post to keep it here.' : 'Posts appear here after the extension scans a feed.'}
          </EmptyState>
        ) : view === 'table' ? <PostTable posts={posts} /> : <PostCards posts={posts} isCompact />}
    </div>
  );
}
