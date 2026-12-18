import { useId, useRef, useState } from 'react';
import { cx, useControlled } from './cx';
import { Icon } from './Icon';
import type { ChipInputProps } from './types';

export function ChipInput({ label, value, defaultValue, onChange, placeholder, hint, tone }: ChipInputProps) {
  const [items, setItems] = useControlled<string[]>(value, defaultValue ?? []);
  const [draft, setDraft] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const id = useId();
  const hintId = `${id}-hint`;
  const commit = (next: string[]) => { setItems(next); onChange?.(next); };
  const add = (raw: string) => {
    const v = raw.trim();
    if (!v || items.includes(v)) return;
    commit([...items, v]);
    setDraft('');
  };
  const remove = (v: string, refocus = false) => {
    commit(items.filter((x) => x !== v));
    if (refocus) requestAnimationFrame(() => inputRef.current?.focus());
  };
  return (
    <div className={cx('ow-chipin', tone === 'block' && 'ow-chipin--block')}>
      {label ? <label className="ow-field__label" htmlFor={id}>{label}</label> : null}
      <div className="ow-chipin__box">
        {items.map((v) => (
          <span key={v} className="ow-chipin__chip">
            {tone === 'block' ? <Icon name="ban" size={12} /> : null}{v}
            <button type="button" className="ow-chipin__x" aria-label={`Remove ${v}`} onClick={() => remove(v, true)}><Icon name="x" size={12} /></button>
          </span>
        ))}
        <input ref={inputRef} id={id} className="ow-chipin__input" value={draft} placeholder={placeholder ?? 'Add…'} aria-label={label ? undefined : 'Add item'}
          aria-describedby={hint ? hintId : undefined}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(draft); }
            else if (e.key === 'Backspace' && !draft && items.length) remove(items[items.length - 1]);
          }} />
      </div>
      {hint ? <div className="ow-field__hint" id={hintId}>{hint}</div> : null}
    </div>
  );
}
