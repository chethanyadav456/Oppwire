import { useEffect, useId, useRef, useState } from 'react';
import { cx, useControlled } from './cx';
import { Icon } from './Icon';
import type { SelectProps } from './types';

export function Select({ label, options, isMultiple: multiple, selected, defaultSelected, onChange, valueLabel, icon, isDefaultOpen: defaultOpen }: SelectProps) {
  const [open, setOpen] = useState(!!defaultOpen);
  const [sel, setSel] = useControlled<string[]>(selected, defaultSelected ?? []);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const optRefs = useRef<(HTMLDivElement | null)[]>([]);
  const shouldFocusOnOpen = useRef(false);
  const listId = useId();

  useEffect(() => {
    if (!open) return;
    if (shouldFocusOnOpen.current) {
      shouldFocusOnOpen.current = false;
      const idx = Math.max(0, options.findIndex((o) => sel.includes(o.value)));
      requestAnimationFrame(() => optRefs.current[idx]?.focus());
    }
    const onDown = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const onFocusIn = (e: FocusEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const openMenu = () => {
    shouldFocusOnOpen.current = true;
    setOpen(true);
  };

  const pick = (v: string) => {
    const next = multiple ? (sel.includes(v) ? sel.filter((x) => x !== v) : [...sel, v]) : [v];
    setSel(next);
    onChange?.(next);
    if (!multiple) {
      setOpen(false);
      trigger.current?.focus();
    }
  };

  const onTriggerKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) openMenu();
      else {
        const idx = Math.max(0, options.findIndex((o) => sel.includes(o.value)));
        optRefs.current[idx]?.focus();
      }
    }
  };

  const onOptionKeyDown = (e: React.KeyboardEvent, i: number, v: string) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(v); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); optRefs.current[(i + 1) % options.length]?.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); optRefs.current[(i - 1 + options.length) % options.length]?.focus(); }
    else if (e.key === 'Home') { e.preventDefault(); optRefs.current[0]?.focus(); }
    else if (e.key === 'End') { e.preventDefault(); optRefs.current[options.length - 1]?.focus(); }
    else if (e.key === 'Tab') { setOpen(false); }
  };

  const names = options.filter((o) => sel.includes(o.value)).map((o) => o.label);
  const summary = valueLabel || (names.length === 0 ? null : names.length <= 2 ? names.join(', ') : `${names.length} selected`);
  const activeIdx = Math.max(0, options.findIndex((o) => sel.includes(o.value)));

  return (
    <div className="ow-select" ref={root}>
      <button
        ref={trigger}
        type="button"
        className={cx('ow-select__btn', !!summary && 'is-active')}
        aria-haspopup="listbox"
        aria-expanded={open ? 'true' : 'false'}
        aria-controls={open ? listId : undefined}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={onTriggerKeyDown}
      >
        {icon ? <Icon name={icon} size={14} /> : null}
        <span className="ow-select__label">{label}</span>
        {summary ? <span className="ow-select__value">{summary}</span> : null}
        <Icon name="chevron-down" size={14} />
      </button>
      {open ? (
        <div id={listId} className="ow-menu" role="listbox" aria-multiselectable={multiple ? 'true' : undefined} aria-label={label}>
          {options.map((o, i) => {
            const on = sel.includes(o.value);
            return (
              <div
                key={o.value}
                ref={(el) => { optRefs.current[i] = el; }}
                role="option"
                aria-selected={on ? 'true' : 'false'}
                tabIndex={i === activeIdx ? 0 : -1}
                className={cx('ow-menu__item', on && 'is-selected')}
                onClick={() => pick(o.value)}
                onKeyDown={(e) => onOptionKeyDown(e, i, o.value)}
              >
                <span className="ow-menu__check">{on ? <Icon name="check" size={14} /> : null}</span>
                {o.leading ?? null}
                <span className="ow-menu__label">{o.label}</span>
                {o.meta != null ? <span className="ow-menu__meta">{o.meta}</span> : null}
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
