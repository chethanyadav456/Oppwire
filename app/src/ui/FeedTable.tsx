import { CategoryChip } from './CategoryChip';
import { cx } from './cx';
import { DeadlineChip } from './DeadlineChip';
import { PriorityBars } from './PriorityBars';
import { SourceGlyph } from './SourceGlyph';
import type { FeedTableProps } from './types';

export function FeedTable({ rows, selectedIndex, onSelect, density }: FeedTableProps) {
  return (
    <table className={cx('ow-table', density === 'comfortable' && 'ow-table--comfy')} aria-label="Posts">
      <thead>
        <tr>
          <th className="ow-table__src"><span className="ow-sr">Source</span></th>
          <th>Post</th><th>Category</th><th>Priority</th><th>Deadline</th>
          <th className="ow-table__num">Seen</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={r.id ?? i} tabIndex={0} data-selected={i === selectedIndex ? 'true' : undefined} aria-current={i === selectedIndex ? 'true' : undefined}
            className={cx(i === selectedIndex && 'is-selected', r.dismissed && 'is-dismissed', r.isNew && 'is-new')}
            onClick={() => onSelect?.(i)}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect?.(i); } }}>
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
