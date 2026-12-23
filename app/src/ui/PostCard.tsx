import { Button } from './Button';
import { CategoryChip } from './CategoryChip';
import { Checkbox } from './Checkbox';
import { cx } from './cx';
import { DeadlineChip } from './DeadlineChip';
import { PriorityBars } from './PriorityBars';
import { SourceGlyph } from './SourceGlyph';
import { LocationTag, Tag } from './Tag';
import { Tooltip } from './Tooltip';
import type { PostCardProps } from './types';

export function PostCard(p: PostCardProps) {
  const state = p.state ?? 'default';
  if (state === 'dismissed') {
    return (
      <div
        className="ow-card ow-card--dismissed"
        tabIndex={0}
        data-selected={p.isSelected ? 'true' : undefined}
        onClick={p.onSelect}
        onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); p.onSelect?.(); } }}
      >
        {p.onCheck ? <Checkbox ariaLabel={`Select post by ${p.author}`} isChecked={p.isChecked} onChange={p.onCheck} /> : null}
        <SourceGlyph source={p.source} />
        <span className="ow-card__dismissed-text">{p.author} · Dismissed</span>
        <Button variant="ghost" size="sm" onClick={(e) => { e.stopPropagation(); p.onUndo?.(); }}>Undo</Button>
      </div>
    );
  }
  const stop = (fn?: () => void) => (e: React.MouseEvent) => { e.stopPropagation(); fn?.(); };
  const onKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      p.onSelect?.();
    }
  };
  return (
    <article
      className={cx('ow-card', `ow-card--${state}`, p.isCompact && 'ow-card--compact')}
      tabIndex={0}
      data-selected={state === 'selected' ? 'true' : undefined}
      onClick={p.onSelect}
      onKeyDown={onKeyDown}
    >
      <div className="ow-card__head">
        {p.onCheck ? <Checkbox ariaLabel={`Select post by ${p.author}`} isChecked={p.isChecked} onChange={p.onCheck} /> : null}
        {p.isNew ? <><span className="ow-card__new" aria-hidden="true" /><span className="ow-sr">New</span></> : null}
        <SourceGlyph source={p.source} />
        <span className="ow-card__author">{p.author}</span>
        <span className="ow-card__seen">{`seen ${p.seenAgo} ago`}</span>
        <span className="ow-card__spacer" />
        <div className="ow-card__actions">
          <Tooltip content="Open original" kbd="o" side="bottom"><Button variant="ghost" size="sm" isIconOnly icon="external-link" aria-label="Open original (o)" onClick={stop(p.onOpen)} /></Tooltip>
          <Tooltip content={p.isSaved ? 'Saved' : 'Save'} kbd="s" side="bottom"><Button variant="ghost" size="sm" isIconOnly icon="bookmark" aria-label={p.isSaved ? 'Saved (s)' : 'Save (s)'} className={p.isSaved ? 'is-active' : undefined} onClick={stop(p.onSave)} /></Tooltip>
          <Tooltip content="Dismiss" kbd="d" side="bottom"><Button variant="ghost" size="sm" isIconOnly icon="x" aria-label="Dismiss (d)" onClick={stop(p.onDismiss)} /></Tooltip>
          <Tooltip content="Mark done" kbd="e" side="bottom"><Button variant="ghost" size="sm" isIconOnly icon="check" aria-label="Mark done (e)" onClick={stop(p.onDone)} /></Tooltip>
        </div>
        <PriorityBars value={p.priority} />
      </div>
      {p.title ? <div className="ow-card__title">{p.title}</div> : null}
      <p className="ow-card__summary">{p.summary}</p>
      <div className="ow-card__meta">
        <CategoryChip category={p.category} />
        {p.daysLeft != null || p.hoursLeft != null || p.minutesLeft != null ? <DeadlineChip daysLeft={p.daysLeft} hoursLeft={p.hoursLeft} minutesLeft={p.minutesLeft} verb={p.deadlineVerb} /> : null}
        {p.location ? <LocationTag>{p.location}</LocationTag> : null}
        {(p.tags ?? []).map((t) => <Tag key={t}>{t}</Tag>)}
      </div>
    </article>
  );
}
