import { useRef } from 'react';
import { cx, useControlled } from './cx';
import type { TabsProps } from './types';

export function Tabs({ items, value, defaultValue, onChange, label, idPrefix }: TabsProps) {
  const [cur, set] = useControlled<string | undefined>(value, defaultValue !== undefined ? defaultValue : items[0]?.value);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  const selectIndex = (index: number) => {
    const item = items[index];
    if (!item) return;
    set(item.value);
    onChange?.(item.value);
    refs.current[index]?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent, i: number) => {
    if (!items.length) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); selectIndex((i + 1) % items.length); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); selectIndex((i - 1 + items.length) % items.length); }
    else if (e.key === 'Home') { e.preventDefault(); selectIndex(0); }
    else if (e.key === 'End') { e.preventDefault(); selectIndex(items.length - 1); }
  };

  return (
    <div className="ow-tabs" role="tablist" aria-label={label}>
      {items.map((t, i) => {
        const on = t.value === cur;
        return (
          <button
            key={t.value}
            ref={(el) => { refs.current[i] = el; }}
            id={idPrefix ? `${idPrefix}-tab-${t.value}` : undefined}
            type="button"
            role="tab"
            aria-selected={on ? 'true' : 'false'}
            aria-controls={idPrefix ? `${idPrefix}-panel` : undefined}
            tabIndex={on ? 0 : -1}
            className={cx('ow-tab', on && 'is-on')}
            onClick={() => { set(t.value); onChange?.(t.value); }}
            onKeyDown={(e) => onKeyDown(e, i)}
          >
            {t.label}{t.count != null ? <span className="ow-tab__count">{t.count}</span> : null}
          </button>
        );
      })}
    </div>
  );
}
