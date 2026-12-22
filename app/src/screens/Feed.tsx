import { useMemo, useState } from 'react';
import { useStore } from '../data/store';
import type { Category, Source } from '../data/types';
import { until } from '../lib/time';
import { getSetting, setSetting } from '../lib/settings';
import { comparePosts, DEFAULT_SORT, isSortState, SORTS, type SortState } from '../lib/sort';
import { downloadText, postsToCSV, postsToJSON, postsToMarkdown } from '../lib/export';
import { Button, EmptyState, FilterChip, Select, SegmentedControl, Skeleton, SourceGlyph, TextField } from '../ui';
import { usePostActions } from '../app/actions';
import { useBlockFilter, useDelayed, useServerSearch, useVisiblePosts } from '../app/hooks';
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
  const { all, dismissed } = useVisiblePosts();
  const { flags, postsLoading } = useStore();
  const skeleton = useDelayed(postsLoading);
  const [view, setView] = useState<View>(() => getSetting<View>(`view.${key}`, 'list'));
  const [sort, setSort] = useState<SortState>(() => {
    const stored = getSetting(`sort.${key}`, DEFAULT_SORT);
    return isSortState(stored) ? stored : DEFAULT_SORT;
  });
  const [showDismissed, setShowDismissed] = useState(false);
  const [q, setQ] = useState('');
  const [src, setSrc] = useState<string[]>([]);
  const [cat, setCat] = useState<string[]>([]);
  const [prio, setPrio] = useState<string[]>([]);
  const [date, setDate] = useState<string[]>([]);
  const [hasDeadline, setHasDeadline] = useState(false);
  const [saved, setSaved] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const act = usePostActions();
  const unblocked = useBlockFilter();
  const serverHits = useServerSearch(q);

  const posts = useMemo(() => {
    const needle = q.trim().toLowerCase();
    // Server hits reach posts of any age, so they replace the in-memory window as the base when the search has landed.
    const base = serverHits
      ? unblocked(serverHits).filter((p) => (showDismissed ? flags[p.id]?.dismissed : !flags[p.id]?.dismissed))
      : showDismissed ? dismissed : all;
    return base.filter((p) => {
      if (savedOnly && !flags[p.id]?.saved) return false;
      if (saved && !flags[p.id]?.saved) return false;
      if (hasDeadline && !p.deadline) return false;
      if (src.length && !src.includes(p.source)) return false;
      if (cat.length && !cat.includes(p.category)) return false;
      if (prio.length && p.priority < Number(prio[0])) return false;
      if (date.length && Date.now() - Date.parse(p.seenAt) > RANGE[date[0]]) return false;
      return !needle || `${p.author} ${p.title ?? ''} ${p.summary} ${p.text} ${p.tags.join(' ')} ${p.location ?? ''}`.toLowerCase().includes(needle);
    }).sort((a, b) => comparePosts(sort.by, sort.dir, a, b));
  }, [all, dismissed, flags, savedOnly, saved, hasDeadline, src, cat, prio, date, q, showDismissed, sort, serverHits, unblocked]);

  useListIds(posts.map((p) => p.id));
  const visible = new Set(posts.map((p) => p.id));
  const chosen = [...checked].filter((id) => visible.has(id));
  const toggleCheck = (id: string, on: boolean) => {
    setChecked((cur) => { const next = new Set(cur); if (on) next.add(id); else next.delete(id); return next; });
  };
  const checkAll = (on: boolean) => setChecked(on ? new Set(posts.map((p) => p.id)) : new Set());
  const exitSelecting = () => { setSelecting(false); setChecked(new Set()); };
  const batch = (op: 'done' | 'dismiss' | 'save' | 'unsave') => { if (chosen.length) act.bulk(chosen, op); setChecked(new Set()); };
  const allSaved = chosen.length > 0 && chosen.every((id) => flags[id]?.saved);
  const filtered = !!q || src.length > 0 || cat.length > 0 || prio.length > 0 || date.length > 0 || hasDeadline || saved || showDismissed;
  const clear = () => { setQ(''); setSrc([]); setCat([]); setPrio([]); setDate([]); setHasDeadline(false); setSaved(false); setShowDismissed(false); };
  const changeSort = (next: SortState) => { setSort(next); setSetting(`sort.${key}`, next); };
  const sortColumn = (column: string) => {
    const preset = SORTS.find((s) => s.value === column);
    if (!preset) return;
    changeSort(sort.by === preset.value ? { by: preset.value, dir: sort.dir === 'asc' ? 'desc' : 'asc' } : { by: preset.value, dir: preset.dir });
  };
  const changeView = (v: string) => { setView(v as View); setSetting(`view.${key}`, v); };
  const upcoming = posts.filter((p) => p.deadline && (until(p.deadline)?.daysLeft ?? -1) >= 0).length;
  const exportAs = (format: string) => {
    const stamp = new Date().toISOString().slice(0, 10);
    const mime = { markdown: 'text/markdown', csv: 'text/csv', json: 'application/json' }[format] ?? 'text/plain';
    const text = format === 'markdown' ? postsToMarkdown(posts) : format === 'csv' ? postsToCSV(posts) : postsToJSON(posts);
    downloadText(`oppwire-${key}-${stamp}.${format === 'markdown' ? 'md' : format}`, text, mime);
  };

  return (
    <div className="screen">
      <div className="screen__head">
        <h1 className="title-lg">{savedOnly ? 'Saved' : 'Feed'}</h1>
        <span className="mono-sm">{posts.length}</span>
        {upcoming ? <span className="screen__sub body-sm">{upcoming} with a deadline</span> : null}
        <span className="spacer" />
        <Select label="Export" icon="download" selected={[]} onChange={(v) => v[0] && exportAs(v[0])} options={[{ value: 'markdown', label: 'As Markdown' }, { value: 'csv', label: 'As CSV' }, { value: 'json', label: 'As JSON' }]} />
        <Button variant={selecting ? 'primary' : 'secondary'} size="sm" icon="check" aria-pressed={selecting} onClick={() => (selecting ? exitSelecting() : setSelecting(true))}>Select</Button>
        <SegmentedControl label="View" size="sm" value={view} onChange={changeView} options={[{ value: 'list', icon: 'list', title: 'List view' }, { value: 'table', icon: 'table-2', title: 'Table view' }]} />
      </div>
      <div className="filters" role="search" aria-label="Filter posts">
        <TextField aria-label="Search posts" placeholder="Search posts, authors, tags" value={q} onChange={(e) => setQ(e.target.value)} />
        <Select label="Source" icon="globe" isMultiple selected={src} onChange={setSrc} options={SOURCES.map((s) => ({ value: s, label: NAMES[s], leading: <SourceGlyph source={s} /> }))} />
        <Select label="Category" icon="tag" isMultiple selected={cat} onChange={setCat} options={CATEGORIES.map((c) => ({ value: c, label: c[0].toUpperCase() + c.slice(1) }))} />
        <Select label="Priority" icon="trending-up" selected={prio} onChange={setPrio} options={[2, 3, 4, 5].map((n) => ({ value: String(n), label: `P${n} and above` }))} />
        <Select label="Date" icon="calendar" selected={date} onChange={setDate} options={DATES} />
        <Select label="Sort" icon="filter" selected={[sort.by]} onChange={(v) => { const preset = SORTS.find((s) => s.value === v[0]); if (preset) changeSort({ by: preset.value, dir: preset.dir }); }} options={SORTS} />
        <FilterChip icon="clock" isPressed={hasDeadline} onChange={setHasDeadline}>Has deadline</FilterChip>
        {savedOnly ? null : <FilterChip icon="bookmark" isPressed={saved} onChange={setSaved}>Saved</FilterChip>}
        <FilterChip icon="eye-off" isPressed={showDismissed} onChange={setShowDismissed}>Dismissed</FilterChip>
        {filtered ? <Button variant="ghost" size="sm" onClick={clear}>Clear</Button> : null}
      </div>
      {selecting ? (
        <div className="rowflex batchbar" role="toolbar" aria-label="Batch actions">
          <span className="mono-sm">{chosen.length} selected</span>
          <span className="spacer" />
          <Button size="sm" icon="check" disabled={!chosen.length} onClick={() => batch('done')}>Mark done</Button>
          <Button size="sm" icon="x" disabled={!chosen.length} onClick={() => batch('dismiss')}>Dismiss</Button>
          <Button size="sm" icon="bookmark" disabled={!chosen.length} onClick={() => batch(allSaved ? 'unsave' : 'save')}>{allSaved ? 'Unsave' : 'Save'}</Button>
          <Button variant="ghost" size="sm" onClick={() => checkAll(chosen.length < posts.length)}>{chosen.length < posts.length ? 'Select all' : 'Select none'}</Button>
          <Button variant="ghost" size="sm" onClick={exitSelecting}>Cancel</Button>
        </div>
      ) : null}
      {postsLoading ? (skeleton ? <Skeleton kind={view === 'table' ? 'row' : 'card'} count={view === 'table' ? 6 : 3} /> : null)
        : !posts.length ? (
          <EmptyState icon={savedOnly ? 'bookmark' : 'inbox'} title={filtered ? 'No posts match these filters' : savedOnly ? 'Nothing saved yet' : 'No posts yet'}
            action={filtered ? <Button onClick={clear}>Clear filters</Button> : undefined}>
            {filtered ? 'Try a wider date range or fewer filters.' : savedOnly ? 'Press s on a post to keep it here.' : 'Posts appear here after the extension scans a feed.'}
          </EmptyState>
        ) : view === 'table'
          ? <PostTable posts={posts} sortBy={sort.by} sortDir={sort.dir} onSort={sortColumn} selecting={selecting} checked={checked} onToggleCheck={toggleCheck} onCheckAll={checkAll} />
          : <PostCards posts={posts} isCompact selecting={selecting} checked={checked} onToggleCheck={toggleCheck} />}
    </div>
  );
}
