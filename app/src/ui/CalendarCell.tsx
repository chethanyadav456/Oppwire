import { cx } from './cx';
import type { CalendarCellProps } from './types';

export function CalendarCell({
  day,
  events = [],
  isToday: today,
  isSelected: selected,
  isOutside: outside,
  maxEvents = 3,
  isFocused: focused,
  isExpanded: expanded,
  onSelectEvent,
  onExpand,
  onCollapse,
}: CalendarCellProps) {
  const visible = expanded ? events : events.slice(0, maxEvents);
  const hiddenCount = expanded ? 0 : Math.max(0, events.length - maxEvents);
  const evTabIndex = focused === false ? -1 : 0;

  return (
    <div className={cx('ow-cal', outside && 'is-outside', today && 'is-today', selected && 'is-selected')}>
      <span className="ow-cal__day" aria-label={today ? `Today, ${day}` : undefined}>{day}</span>
      {visible.map((e, i) => {
        const label = `${e.time ? `${e.time} ` : ''}${e.title}`;
        return onSelectEvent ? (
          <button
            key={i}
            type="button"
            tabIndex={evTabIndex}
            className={`ow-cal__ev ow-cal__ev--${e.category || 'noise'}`}
            title={label}
            onClick={(ev) => { ev.stopPropagation(); onSelectEvent(i); }}
          >
            <span className="ow-cal__dot" aria-hidden="true" />
            {e.time ? <span className="ow-cal__time">{e.time}</span> : null}
            <span className="ow-cal__title">{e.title}</span>
          </button>
        ) : (
          <span key={i} className={`ow-cal__ev ow-cal__ev--${e.category || 'noise'}`} title={label}>
            <span className="ow-cal__dot" aria-hidden="true" />
            {e.time ? <span className="ow-cal__time">{e.time}</span> : null}
            <span className="ow-cal__title">{e.title}</span>
          </span>
        );
      })}
      {hiddenCount > 0 ? (
        onExpand ? (
          <button
            type="button"
            tabIndex={evTabIndex}
            className="ow-cal__more"
            aria-label={`Show ${hiddenCount} more events`}
            onClick={(ev) => { ev.stopPropagation(); onExpand(); }}
          >
            {`+${hiddenCount} more`}
          </button>
        ) : <span className="ow-cal__more">{`+${hiddenCount} more`}</span>
      ) : null}
      {expanded && onCollapse ? (
        <button
          type="button"
          tabIndex={evTabIndex}
          className="ow-cal__more"
          aria-label="Show fewer events"
          onClick={(ev) => { ev.stopPropagation(); onCollapse(); }}
        >
          Show less
        </button>
      ) : null}
    </div>
  );
}
