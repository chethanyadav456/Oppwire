import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../data/store';
import type { Category, Post } from '../data/types';
import { clockTime, until } from '../lib/time';
import { downloadText, postsToICS } from '../lib/export';
import { getSetting, setSetting } from '../lib/settings';
import { AgendaRow, Button, CalendarCell, EmptyState, FilterChip, SegmentedControl, Tooltip } from '../ui';
import { useVisiblePosts } from '../app/hooks';
import { useListIds, useSelection } from '../app/selection';

const MONTH = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' });
const DAYLONG = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
const CELL_DATE = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const CATEGORIES: Category[] = ['opportunity', 'event', 'concept', 'news', 'noise'];
const key = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

export function Calendar() {
  const { all } = useVisiblePosts();
  const { setFlag } = useStore();
  const sel = useSelection();
  const [view, setView] = useState<string>(() => getSetting('view.calendar', 'month'));
  const [month, setMonth] = useState(() => { const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), 1); });
  const [focusedDate, setFocusedDate] = useState<Date>(() => new Date());
  const [expandedDay, setExpandedDay] = useState<string | null>(null);
  const [cat, setCat] = useState<Category[]>([]);
  const [includePast, setIncludePast] = useState(false);
  const cellRefs = useRef(new Map<string, HTMLDivElement>());
  const shouldFocusCell = useRef(false);

  const dated = useMemo(() => all.filter((p) => p.deadline && (!cat.length || cat.includes(p.category))).sort((a, b) => Date.parse(a.deadline!) - Date.parse(b.deadline!)), [all, cat]);
  const byDay = useMemo(() => {
    const m = new Map<string, Post[]>();
    for (const p of dated) { const k = key(new Date(p.deadline!)); m.set(k, [...(m.get(k) ?? []), p]); }
    return m;
  }, [dated]);

  // Monday-first grid of whole weeks.
  const first = new Date(month);
  const lead = (first.getDay() + 6) % 7;
  const cells = Array.from({ length: Math.ceil((lead + new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()) / 7) * 7 }, (_, i) => new Date(month.getFullYear(), month.getMonth(), 1 - lead + i));
  const weeks = Array.from({ length: Math.ceil(cells.length / 7) }, (_, w) => cells.slice(w * 7, w * 7 + 7));
  const todayKey = key(new Date());

  const focusedInGrid = cells.some((d) => key(d) === key(focusedDate));
  const activeKey = focusedInGrid ? key(focusedDate) : cells.some((d) => key(d) === todayKey) ? todayKey : key(new Date(month.getFullYear(), month.getMonth(), 1));

  useEffect(() => {
    if (!shouldFocusCell.current) return;
    shouldFocusCell.current = false;
    cellRefs.current.get(activeKey)?.focus();
  }, [activeKey, month]);

  const agenda = dated.filter((p) => includePast || (until(p.deadline)?.daysLeft ?? -1) >= 0 || key(new Date(p.deadline!)) === todayKey);
  const days = useMemo(() => {
    const m = new Map<string, { label: string; posts: Post[] }>();
    for (const p of agenda) { const d = new Date(p.deadline!); const k = key(d); const g = m.get(k) ?? { label: DAYLONG.format(d), posts: [] }; g.posts.push(p); m.set(k, g); }
    return [...m.values()];
  }, [agenda]);
  useListIds(view === 'agenda' ? agenda.map((p) => p.id) : []);

  const step = (n: number) => {
    const nextMonth = new Date(month.getFullYear(), month.getMonth() + n, 1);
    setMonth(nextMonth);
    setFocusedDate(nextMonth);
    setExpandedDay(null);
  };

  const moveFocusTo = (target: Date) => {
    shouldFocusCell.current = true;
    setFocusedDate(target);
    if (target.getFullYear() !== month.getFullYear() || target.getMonth() !== month.getMonth()) {
      setMonth(new Date(target.getFullYear(), target.getMonth(), 1));
      setExpandedDay(null);
    }
  };

  const pick = (p: Post, d?: Date) => {
    if (d) setFocusedDate(d);
    sel.select(p.id, true);
    setFlag(p.id, { seen: true });
  };

  const onCellKeyDown = (e: React.KeyboardEvent<HTMLDivElement>, d: Date, posts: Post[]) => {
    if (e.key === 'ArrowRight') { e.preventDefault(); moveFocusTo(new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); moveFocusTo(new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1)); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); moveFocusTo(new Date(d.getFullYear(), d.getMonth(), d.getDate() + 7)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); moveFocusTo(new Date(d.getFullYear(), d.getMonth(), d.getDate() - 7)); }
    else if (e.key === 'Home') { e.preventDefault(); const dow = (d.getDay() + 6) % 7; moveFocusTo(new Date(d.getFullYear(), d.getMonth(), d.getDate() - dow)); }
    else if (e.key === 'End') { e.preventDefault(); const dow = (d.getDay() + 6) % 7; moveFocusTo(new Date(d.getFullYear(), d.getMonth(), d.getDate() + (6 - dow))); }
    else if (e.key === 'PageUp') { e.preventDefault(); shouldFocusCell.current = true; moveFocusTo(new Date(d.getFullYear(), d.getMonth() - 1, d.getDate())); }
    else if (e.key === 'PageDown') { e.preventDefault(); shouldFocusCell.current = true; moveFocusTo(new Date(d.getFullYear(), d.getMonth() + 1, d.getDate())); }
    else if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) {
      e.preventDefault();
      if (posts.length) {
        const curIdx = posts.findIndex((p) => p.id === sel.selectedId);
        const nextPost = posts[curIdx >= 0 ? (curIdx + 1) % posts.length : 0];
        pick(nextPost, d);
      }
    }
  };

  return (
    <div className="screen">
      <div className="screen__head">
        <h1 className="title-lg">Calendar</h1>
        {view === 'month' ? (
          <div className="rowflex">
            <Tooltip content="Previous month" side="bottom"><Button variant="ghost" size="sm" isIconOnly icon="chevron-left" aria-label="Previous month" onClick={() => step(-1)} /></Tooltip>
            <span className="body-strong" aria-live="polite">{MONTH.format(month)}</span>
            <Tooltip content="Next month" side="bottom"><Button variant="ghost" size="sm" isIconOnly icon="chevron-right" aria-label="Next month" onClick={() => step(1)} /></Tooltip>
            <Button variant="ghost" size="sm" onClick={() => { const n = new Date(); setMonth(new Date(n.getFullYear(), n.getMonth(), 1)); setFocusedDate(n); setExpandedDay(null); }}>Today</Button>
          </div>
        ) : null}
        <span className="spacer" />
        {dated.length ? (
          <Button variant="secondary" size="sm" icon="download" onClick={() => downloadText(`oppwire-deadlines-${new Date().toISOString().slice(0, 10)}.ics`, postsToICS(dated), 'text/calendar')}>Export .ics</Button>
        ) : null}
        <SegmentedControl label="Calendar view" size="sm" value={view} onChange={(v) => { setView(v); setSetting('view.calendar', v); }} options={[{ value: 'month', label: 'Month' }, { value: 'agenda', label: 'Agenda' }]} />
      </div>
      <div className="rowflex" role="group" aria-label="Calendar filters">
        {CATEGORIES.map((c) => (
          <FilterChip key={c} isPressed={cat.includes(c)} onChange={(on) => setCat((cur) => (on ? [...cur, c] : cur.filter((x) => x !== c)))}>{c[0].toUpperCase() + c.slice(1)}</FilterChip>
        ))}
        {view === 'agenda' ? <FilterChip icon="clock" isPressed={includePast} onChange={setIncludePast}>Include past</FilterChip> : null}
      </div>
      {!dated.length ? (
        <EmptyState icon="calendar" title="No dates yet">Posts with a deadline or start time show up here.</EmptyState>
      ) : view === 'month' ? (
        <div className="cal-grid" role="grid" aria-label={MONTH.format(month)}>
          <div className="cal-row" role="row">
            {DOW.map((d) => <div key={d} className="cal-dow overline" role="columnheader">{d}</div>)}
          </div>
          {weeks.map((week, wi) => (
            <div key={wi} className="cal-row" role="row">
              {week.map((d) => {
                const k = key(d);
                const posts = byDay.get(k) ?? [];
                const isToday = k === todayKey;
                const isSelected = posts.some((p) => p.id === sel.selectedId);
                const isCellFocused = k === activeKey;
                const summary = posts.length
                  ? `${posts.length} ${posts.length === 1 ? 'event' : 'events'}: ${posts.map((p) => p.title ?? p.author).join(', ')}`
                  : 'no events';
                const ariaLabel = `${CELL_DATE.format(d)}${isToday ? ', Today' : ''}, ${summary}`;
                return (
                  <div
                    key={k}
                    ref={(el) => { if (el) cellRefs.current.set(k, el); else cellRefs.current.delete(k); }}
                    className="cal-cell"
                    role="gridcell"
                    tabIndex={isCellFocused ? 0 : -1}
                    aria-label={ariaLabel}
                    aria-selected={isSelected ? 'true' : 'false'}
                    data-selected={isSelected ? 'true' : undefined}
                    onClick={() => { setFocusedDate(d); if (posts[0]) pick(posts[0], d); }}
                    onKeyDown={(e) => onCellKeyDown(e, d, posts)}
                  >
                    <CalendarCell
                      day={d.getDate()}
                      isOutside={d.getMonth() !== month.getMonth()}
                      isToday={isToday}
                      isSelected={isSelected}
                      isFocused={isCellFocused}
                      isExpanded={expandedDay === k}
                      onSelectEvent={(idx) => posts[idx] && pick(posts[idx], d)}
                      onExpand={() => setExpandedDay(k)}
                      onCollapse={() => setExpandedDay(null)}
                      events={posts.map((p) => ({ title: p.title ?? p.author, category: p.category, time: clockTime(p.deadline!) }))}
                    />
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      ) : (
        <div className="stack">
          {days.map((g) => (
            <section className="agenda-day" key={g.label} aria-label={g.label}>
              <h2 className="overline">{g.label}</h2>
              {g.posts.map((p) => {
                const d = until(p.deadline);
                return <AgendaRow key={p.id} date={new Date(p.deadline!).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })} time={clockTime(p.deadline!)}
                  title={p.title ?? p.summary} category={p.category} source={p.source} location={p.location} daysLeft={d?.daysLeft} hoursLeft={d?.hoursLeft} minutesLeft={d?.minutesLeft} verb={p.deadlineVerb}
                  isSelected={sel.selectedId === p.id} onSelect={() => pick(p)} />;
              })}
            </section>
          ))}
          {!days.length ? <EmptyState icon="calendar" title="Nothing coming up">Upcoming deadlines and events appear here.</EmptyState> : null}
        </div>
      )}
    </div>
  );
}
