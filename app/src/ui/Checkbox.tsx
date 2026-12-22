import { useId } from 'react';
import { cx, useControlled } from './cx';
import { Icon } from './Icon';
import type { CheckboxProps } from './types';

export function Checkbox({ label, ariaLabel, hint, isChecked: checked, isDefaultChecked: defaultChecked, onChange, isDisabled: disabled, id: givenId }: CheckboxProps) {
  const auto = useId();
  const id = givenId ?? auto;
  const [on, set] = useControlled(checked, !!defaultChecked);
  return (
    <label className={cx('ow-check', disabled && 'is-disabled')} htmlFor={id} onClick={(e) => e.stopPropagation()}>
      <input id={id} type="checkbox" className="ow-check__input" checked={on} disabled={disabled} aria-label={ariaLabel} onChange={(e) => { set(e.target.checked); onChange?.(e.target.checked); }} />
      <span className="ow-check__box" aria-hidden="true"><Icon name="check" size={12} strokeWidth={3} /></span>
      {label != null ? <span className="ow-check__text"><span className="ow-check__label">{label}</span>{hint ? <span className="ow-check__hint">{hint}</span> : null}</span> : null}
    </label>
  );
}
