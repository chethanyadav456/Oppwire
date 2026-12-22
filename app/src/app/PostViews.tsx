import { useStore } from '../data/store';
import { cardProps, feedRow } from '../data/view';
import type { Post } from '../data/types';
import { FeedTable, PostCard } from '../ui';
import { usePostActions } from './actions';
import { useSelection } from './selection';

export interface BulkProps {
  /** Selection mode: clicks toggle membership instead of opening the detail panel. */
  selecting?: boolean;
  checked?: Set<string>;
  onToggleCheck?: (id: string, on: boolean) => void;
  onCheckAll?: (on: boolean) => void;
}

export function PostCards({ posts, isCompact: compact, selecting, checked, onToggleCheck }: { posts: Post[]; isCompact?: boolean } & BulkProps) {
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
          isChecked={checked?.has(p.id)}
          onCheck={selecting ? (on) => onToggleCheck?.(p.id, on) : undefined}
          onSelect={selecting ? () => onToggleCheck?.(p.id, !checked?.has(p.id)) : () => { sel.select(p.id, true); setFlag(p.id, { seen: true }); }}
          onOpen={() => act.open(p)} onSave={() => act.save(p)} onDismiss={() => act.dismiss(p)} onDone={() => act.done(p)}
          onUndo={() => act.restore(p)}
        />
      ))}
    </div>
  );
}

export function PostTable({ posts, sortBy, sortDir, onSort, selecting, checked, onToggleCheck, onCheckAll }: { posts: Post[]; sortBy?: string; sortDir?: 'asc' | 'desc'; onSort?: (column: string) => void } & BulkProps) {
  const { flags, setFlag } = useStore();
  const sel = useSelection();
  return (
    <FeedTable
      rows={posts.map((p) => feedRow(p, flags[p.id]))}
      selectedIndex={posts.findIndex((p) => p.id === sel.selectedId)}
      onSelect={(i) => {
        if (selecting) { onToggleCheck?.(posts[i].id, !checked?.has(posts[i].id)); return; }
        sel.select(posts[i].id, true);
        setFlag(posts[i].id, { seen: true });
      }}
      sortBy={sortBy} sortDir={sortDir} onSort={onSort}
      checks={selecting ? posts.map((p) => checked?.has(p.id) ?? false) : undefined}
      onCheck={selecting ? (i, on) => onToggleCheck?.(posts[i].id, on) : undefined}
      onCheckAll={onCheckAll}
    />
  );
}
