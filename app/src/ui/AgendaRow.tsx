import { CategoryChip } from './CategoryChip';
import { cx } from './cx';
import { DeadlineChip } from './DeadlineChip';
import { SourceGlyph } from './SourceGlyph';
import type { AgendaRowProps } from './types';

export function AgendaRow({ date, time, title, category, source, location, daysLeft, hoursLeft, minutesLeft, verb, isSelected: selected, onSelect }: AgendaRowProps) {
  return (
    <button
      type="button"
      className={cx('ow-agenda', selected && 'is-selected')}
      aria-pressed={selected ? 'true' : undefined}
      data-selected={selected ? 'true' : undefined}
      onClick={onSelect}
    >
      <div className="ow-agenda__when"><span className="ow-agenda__date">{date}</span>{time ? <span className="ow-agenda__time">{time}</span> : null}</div>
      <span className={`ow-agenda__bar ow-agenda__bar--${category || 'noise'}`} aria-hidden="true" />
      <div className="ow-agenda__body">
        <span className="ow-agenda__title">{title}</span>
        <span className="ow-agenda__meta">
          <CategoryChip category={category} />
          {source ? <SourceGlyph source={source} hasName /> : null}
          {location ? <span className="ow-agenda__loc">{location}</span> : null}
        </span>
      </div>
      {daysLeft != null || hoursLeft != null || minutesLeft != null ? <DeadlineChip daysLeft={daysLeft} hoursLeft={hoursLeft} minutesLeft={minutesLeft} verb={verb} /> : null}
    </button>
  );
}
