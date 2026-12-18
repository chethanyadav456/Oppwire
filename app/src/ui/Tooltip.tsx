import { useState } from 'react';
import { cx } from './cx';
import { Kbd } from './Kbd';
import type { TooltipProps } from './types';

export function Tooltip({ content, kbd, side, isOpen: open, children }: TooltipProps) {
  const [dismissed, setDismissed] = useState(false);
  return (
    <span
      className={cx('ow-tip', open && 'is-open', side === 'bottom' && 'ow-tip--bottom')}
      onKeyDown={(e) => { if (e.key === 'Escape') setDismissed(true); }}
      onBlur={() => setDismissed(false)}
      onMouseLeave={() => setDismissed(false)}
    >
      {children}
      {!dismissed || open ? (
        <span className="ow-tip__bubble" role="tooltip">{content}{kbd ? <Kbd>{kbd}</Kbd> : null}</span>
      ) : null}
    </span>
  );
}
