import { useId, useState } from 'react';
import { cx } from './cx';
import { Icon } from './Icon';
import type { TextFieldProps } from './types';

export function TextField({ label, hint, error, isMasked: masked, isMono: mono, id: givenId, className, trailing, type: givenType, ...rest }: TextFieldProps) {
  const auto = useId();
  const id = givenId ?? auto;
  const [shown, setShown] = useState(false);
  const type = masked && !shown ? 'password' : givenType ?? 'text';
  const hintId = `${id}-hint`;
  return (
    <div className={cx('ow-field', !!error && 'is-error', className)}>
      {label ? <label className="ow-field__label" htmlFor={id}>{label}</label> : null}
      <div className="ow-field__box">
        <input {...rest} id={id} type={type} className={cx('ow-field__input', (mono || masked) && 'is-mono')} aria-invalid={error ? 'true' : undefined} aria-describedby={hint || error ? hintId : undefined} />
        {masked ? <button type="button" className="ow-field__eye" aria-label={shown ? 'Hide key' : 'Show key'} aria-pressed={shown ? 'true' : 'false'} onClick={() => setShown(!shown)}><Icon name="eye-off" size={14} /></button> : null}
        {trailing ?? null}
      </div>
      {error ? <div className="ow-field__hint is-error" id={hintId}><Icon name="circle-x" size={13} />{error}</div>
        : hint ? <div className="ow-field__hint" id={hintId}>{masked ? <Icon name="key-round" size={13} /> : null}{hint}</div> : null}
    </div>
  );
}
