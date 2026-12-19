import { Button } from './Button';
import { Icon } from './Icon';
import { TONE_ICON } from './toneIcon';
import type { ToastProps } from './types';

export function Toast({ tone = 'neutral', title, icon, action, onClose, onMouseEnter, onMouseLeave, onFocus, onBlur, children }: ToastProps) {
  return (
    <div className={`ow-toast ow-toast--${tone}`} role={tone === 'error' ? 'alert' : 'status'}
      onMouseEnter={onMouseEnter} onMouseLeave={onMouseLeave} onFocus={onFocus} onBlur={onBlur}>
      <Icon name={icon ?? TONE_ICON[tone]} size={16} />
      <div className="ow-toast__text">
        <div className="ow-toast__title">{title}</div>
        {children ? <div className="ow-toast__body">{children}</div> : null}
      </div>
      {action ?? null}
      {onClose !== undefined ? <Button variant="ghost" size="sm" isIconOnly icon="x" aria-label="Close" onClick={onClose ?? undefined} /> : null}
    </div>
  );
}
