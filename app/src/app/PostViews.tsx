import { useStore } from '../data/store';
import { cardProps, feedRow } from '../data/view';
import type { Post } from '../data/types';
import { FeedTable, PostCard } from '../ui';
import { usePostActions } from './actions';
import { useSelection } from './selection';

export function PostCards({ posts, isCompact: compact }: { posts: Post[]; isCompact?: boolean }) {
  const { flags, setFlag } = useStore();
  const sel = useSelection();
  const act = usePostActions();
  return (
    <div className="stack">
      {posts.map((p) => (
        <PostCard
          key={p.id} {...cardProps(p, flags[p.id])} isCompact={compact}
          state={flags[p.id]?.dismissed ? 'dismissed' : sel.selectedId === p.id ? 'selected' : 'default'}
          isSelected={sel.selectedId === p.id}
          onSelect={() => { sel.select(p.id, true); setFlag(p.id, { seen: true }); }}
          onOpen={() => act.open(p)} onSave={() => act.save(p)} onDismiss={() => act.dismiss(p)} onDone={() => act.done(p)}
          onUndo={() => act.restore(p)}
        />
      ))}
    </div>
  );
}

export function PostTable({ posts, sortBy, sortDir, onSort }: { posts: Post[]; sortBy?: string; sortDir?: 'asc' | 'desc'; onSort?: (column: string) => void }) {
  const { flags, setFlag } = useStore();
  const sel = useSelection();
  return (
    <FeedTable
      rows={posts.map((p) => feedRow(p, flags[p.id]))}
      selectedIndex={posts.findIndex((p) => p.id === sel.selectedId)}
      onSelect={(i) => { sel.select(posts[i].id, true); setFlag(posts[i].id, { seen: true }); }}
      sortBy={sortBy} sortDir={sortDir} onSort={onSort}
    />
  );
}
