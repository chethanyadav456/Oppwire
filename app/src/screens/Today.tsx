import { useState } from 'react';
import { LOW_PRIORITY_HIDDEN } from '../data/fixtures';
import { useStore } from '../data/store';
import type { Category, Post } from '../data/types';
import { byDeadline } from '../data/view';
import { until } from '../lib/time';
import { Button, CategoryChip, EmptyState, Icon, Skeleton } from '../ui';
import { useDelayed, useVisiblePosts } from '../app/hooks';
import { PostCards } from '../app/PostViews';
import { useListIds } from '../app/selection';
import type { Route } from '../app/routes';

const SECTIONS: { category: Category; label: string }[] = [
  { category: 'opportunity', label: 'Opportunities' }, { category: 'event', label: 'Events' },
  { category: 'concept', label: 'Concepts' }, { category: 'news', label: 'News' },
];
const SECTION_LIMIT = 8;

export function Today({ go }: { go: (r: Route) => void }) {
  const { open } = useVisiblePosts();
  const { postsLoading, mode, devices } = useStore();
  const [showLow, setShowLow] = useState(false);
  const skeleton = useDelayed(postsLoading);

  const low = open.filter((p) => p.priority <= 1 || p.category === 'noise');
  const rest = open.filter((p) => !low.includes(p));
  const attention = rest
    .filter((p) => (p.category === 'opportunity' || p.category === 'event') && p.priority >= 3 && (until(p.deadline)?.daysLeft ?? -1) >= 0)
    .sort(byDeadline).slice(0, 5);
  const shown = new Set(attention.map((p) => p.id));
  const sections = SECTIONS.map((s) => ({ ...s, posts: rest.filter((p) => p.category === s.category && !shown.has(p.id)).sort((a, b) => b.priority - a.priority) }))
    .map((s) => ({ ...s, total: s.posts.length, posts: s.posts.slice(0, SECTION_LIMIT) }));
  const lowCount = low.length + (mode === 'mock' ? LOW_PRIORITY_HIDDEN : 0);

  useListIds([...attention, ...sections.flatMap((s) => s.posts), ...(showLow ? low : [])].map((p: Post) => p.id));

  if (postsLoading) return <Screen>{skeleton ? <Skeleton count={3} /> : null}</Screen>;
  if (!open.length) {
    return (
      <Screen>
        <EmptyState size="lg" icon="inbox" title={devices.length ? 'No posts yet' : 'Pair a browser to start collecting'}
          action={<Button variant="primary" onClick={() => go('sources')}>{devices.length ? 'Open Sources & Sync' : 'Pair new browser'}</Button>}>
          {devices.length ? 'Posts appear here a few minutes after the extension scans a feed.' : 'Oppwire collects posts through a browser extension that you pair with this app.'}
        </EmptyState>
      </Screen>
    );
  }
  return (
    <Screen>
      <section className="section" aria-label="Needs attention">
        <div className="section__head"><h2 className="overline">Needs attention</h2><span className="mono-sm">{attention.length}</span></div>
        {attention.length ? <PostCards posts={attention} /> : (
          <EmptyState icon="circle-check" title="You're all caught up">Nothing has a deadline coming up. New posts appear here as they arrive.</EmptyState>
        )}
      </section>
      {sections.filter((s) => s.posts.length).map((s) => (
        <section className="section" key={s.category} aria-label={s.label}>
          <div className="section__head">
            <h2 className="overline">{s.label}</h2><CategoryChip category={s.category} count={s.total} />
            {s.total > s.posts.length ? <><span className="spacer" /><Button variant="ghost" size="sm" onClick={() => go('feed')}>View all in Feed</Button></> : null}
          </div>
          <PostCards posts={s.posts} />
        </section>
      ))}
      {lowCount > 0 ? (
        <section className="section" aria-label="Hidden low-priority posts">
          <button type="button" className="hidden-row" aria-expanded={showLow ? 'true' : 'false'} aria-controls="today-low-priority" onClick={() => setShowLow(!showLow)}>
            <Icon name="eye-off" size={16} />
            <span><span className="hidden-row__n mono">{lowCount}</span> low-priority posts hidden</span>
          </button>
          {showLow ? <div id="today-low-priority"><PostCards posts={low} isCompact /></div> : null}
        </section>
      ) : null}
    </Screen>
  );
}

function Screen({ children }: { children: React.ReactNode }) {
  return (
    <div className="screen">
      <div className="screen__head"><h1 className="title-lg">Today</h1><span className="screen__sub body-sm">Sorted by deadline</span></div>
      {children}
    </div>
  );
}
