import { CategoryChip } from './CategoryChip';
import { Checkbox } from './Checkbox';
import { cx } from './cx';
import { DeadlineChip } from './DeadlineChip';
import { PriorityBars } from './PriorityBars';
import { SourceGlyph } from './SourceGlyph';
import type { FeedTableProps } from './types';

function SortableTh({ column, label, sortBy, sortDir, onSort, className }: {
  column: string; label: string; sortBy?: string; sortDir?: 'asc' | 'desc'; onSort?: (column: string) => void; className?: string;
}) {
  if (!onSort) return <th className={className}>{label}</th>;
  const active = sortBy === column;
  return (
    <th className={className} aria-sort={active ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined}>
      <button type="button" className={cx('ow-table__sort', active && 'is-active')} onClick={() => onSort(column)}>
        {label}
        <span className="ow-table__arrow" aria-hidden="true">{active ? (sortDir === 'asc' ? '↑' : '↓') : '↕'}</span>
      </button>
    </th>
  );
}

export function FeedTable({ rows, selectedIndex, onSelect, density, sortBy, sortDir, onSort, checks, onCheck, onCheckAll }: FeedTableProps) {
  const head = { sortBy, sortDir, onSort };
  const allOn = !!checks?.length && checks.every(Boolean);
  return (
    <table className={cx('ow-table', density === 'comfortable' && 'ow-table--comfy')} aria-label="Posts">
      <thead>
        <tr>
          {checks ? (
            <th className="ow-table__check">
              <Checkbox ariaLabel="Select all posts" isChecked={allOn} onChange={(on) => onCheckAll?.(on)} />
            </th>
          ) : null}
          <th className="ow-table__src"><span className="ow-sr">Source</span></th>
          <th>Post</th>
          <SortableTh column="category" label="Category" {...head} />
          <SortableTh column="priority" label="Priority" {...head} />
          <SortableTh column="deadline" label="Deadline" {...head} />
          <SortableTh column="seen" label="Seen" className="ow-table__num" {...head} />
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={r.id ?? i} tabIndex={0} data-selected={i === selectedIndex ? 'true' : undefined} aria-current={i === selectedIndex ? 'true' : undefined}
            className={cx(i === selectedIndex && 'is-selected', r.dismissed && 'is-dismissed', r.isNew && 'is-new')}
            onClick={() => onSelect?.(i)}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect?.(i); } }}>
            {checks ? (
              <td className="ow-table__check"><Checkbox ariaLabel={`Select post by ${r.author}`} isChecked={checks[i]} onChange={(on) => onCheck?.(i, on)} /></td>
            ) : null}
            <td className="ow-table__src"><SourceGlyph source={r.source} /></td>
            <td className="ow-table__post">{r.isNew ? <span className="ow-sr">New. </span> : null}<span className="ow-table__author">{r.author}</span><span className="ow-table__summary">{r.summary}</span></td>
            <td><CategoryChip category={r.category} /></td>
            <td><PriorityBars value={r.priority} /></td>
            <td>{r.daysLeft != null || r.hoursLeft != null || r.minutesLeft != null ? <DeadlineChip daysLeft={r.daysLeft} hoursLeft={r.hoursLeft} minutesLeft={r.minutesLeft} verb={r.deadlineVerb} /> : <span className="ow-table__none">—</span>}</td>
            <td className="ow-table__num">{r.seenAgo}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
