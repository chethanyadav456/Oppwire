import { Icon } from './Icon';
import type { IconName, SyncIndicatorProps } from './types';

const SYNC: Record<SyncIndicatorProps['state'], { icon: IconName; tone: string; spin?: boolean; text: string }> = {
  idle: { icon: 'circle-check', tone: 'ok', text: 'Synced' },
  syncing: { icon: 'refresh-cw', tone: 'neutral', spin: true, text: 'Syncing' },
  queued: { icon: 'clock', tone: 'warn', text: 'Queued' },
  offline: { icon: 'wifi-off', tone: 'error', text: 'Backend offline' },
};

export function SyncIndicator({ state, count, detail, title, onClick }: SyncIndicatorProps) {
  const st = SYNC[state] ?? SYNC.idle;
  return (
    <button type="button" className={`ow-sync ow-sync--${st.tone}`} title={title} onClick={onClick}>
      <Icon name={st.icon} size={14} isSpinning={st.spin} />
      <span>{st.text}</span>
      {count != null ? <span className="ow-sync__num">{count}</span> : null}
      {detail ? <span className="ow-sync__detail">{detail}</span> : null}
      {title ? <span className="ow-sr">{`, ${title}`}</span> : null}
    </button>
  );
}
