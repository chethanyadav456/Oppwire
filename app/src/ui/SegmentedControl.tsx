import { useRef } from 'react';
import { cx, useControlled } from './cx';
import { Icon } from './Icon';
import type { SegmentedControlProps } from './types';

export function SegmentedControl({ options, value, defaultValue, onChange, label, size }: SegmentedControlProps) {
  const [cur, set] = useControlled<string | undefined>(value, defaultValue !== undefined ? defaultValue : options[0]?.value);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const activeIdx = Math.max(0, options.findIndex((o) => o.value === cur));

  const choose = (idx: number) => {
    const opt = options[idx];
    if (!opt) return;
    set(opt.value);
    onChange?.(opt.value);
    refs.current[idx]?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent, i: number) => {
    if (!options.length) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); choose((i + 1) % options.length); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); choose((i - 1 + options.length) % options.length); }
    else if (e.key === 'Home') { e.preventDefault(); choose(0); }
    else if (e.key === 'End') { e.preventDefault(); choose(options.length - 1); }
  };

  return (
    <div className={cx('ow-seg', size === 'sm' && 'ow-seg--sm')} role="radiogroup" aria-label={label}>
      {options.map((o, i) => {
        const on = o.value === cur;
        return (
          <button
            key={o.value}
            ref={(el) => { refs.current[i] = el; }}
            type="button"
            role="radio"
            aria-checked={on ? 'true' : 'false'}
            tabIndex={i === activeIdx ? 0 : -1}
            title={o.title}
            aria-label={o.label ? undefined : o.title}
            className={cx('ow-seg__opt', on && 'is-on')}
            onClick={() => { set(o.value); onChange?.(o.value); }}
            onKeyDown={(e) => onKeyDown(e, i)}
          >
            {o.icon ? <Icon name={o.icon} size={14} /> : null}{o.label ?? null}
          </button>
        );
      })}
    </div>
  );
}
