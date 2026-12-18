import { cx } from './cx';
import { Icon } from './Icon';
import { StatusPill } from './StatusPill';
import type { ProviderCardProps } from './types';

export function ProviderCard({ name, description, icon, isSelected: selected, meta, status, statusLabel, onSelect, tabIndex = 0 }: ProviderCardProps) {
  return (
    <button type="button" role="radio" aria-checked={selected ? 'true' : 'false'} tabIndex={tabIndex} className={cx('ow-provider', selected && 'is-selected')} onClick={onSelect}>
      <span className="ow-provider__head">
        <span className="ow-provider__icon"><Icon name={icon ?? 'cpu'} size={16} /></span>
        <span className="ow-provider__name">{name}</span>
        <span className="ow-provider__radio" aria-hidden="true" />
      </span>
      <span className="ow-provider__desc">{description}</span>
      {meta || status ? (
        <span className="ow-provider__foot">
          {meta ? <span className="ow-provider__meta">{meta}</span> : null}
          {status ? <StatusPill status={status}>{statusLabel}</StatusPill> : null}
        </span>
      ) : null}
    </button>
  );
}
