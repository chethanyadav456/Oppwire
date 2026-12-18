import { useId } from 'react';
import { cx, useControlled } from './cx';
import type { SwitchProps } from './types';

export function Switch({ label, 'aria-label': ariaLabel, isChecked: checked, isDefaultChecked: defaultChecked, onChange, isDisabled: disabled }: SwitchProps) {
  const labelId = useId();
  const [on, set] = useControlled(checked, !!defaultChecked);
  const toggle = () => {
    if (disabled) return;
    if (checked == null) set(!on);
    onChange?.(!on);
  };
  return (
    <label className={cx('ow-switch', disabled && 'is-disabled')}>
      <button
        type="button"
        role="switch"
        aria-checked={on ? 'true' : 'false'}
        aria-label={ariaLabel}
        aria-labelledby={label ? labelId : undefined}
        disabled={disabled}
        className="ow-switch__track"
        onClick={toggle}
      >
        <span className="ow-switch__thumb" />
      </button>
      {label ? <span id={labelId} className="ow-switch__label">{label}</span> : null}
    </label>
  );
}
