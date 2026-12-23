import { cx, useControlled } from './cx';
import { SOURCES, SourceGlyph } from './SourceGlyph';
import { StatusPill } from './StatusPill';
import { Switch } from './Switch';
import type { SourceRowProps } from './types';

export function SourceRow({ source, lastSynced, postsToday, health, healthLabel, isEnabled: enabled, isDefaultEnabled: defaultEnabled, onToggle, action }: SourceRowProps) {
  const [on, set] = useControlled(enabled, defaultEnabled !== undefined ? defaultEnabled : true);
  return (
    <div className={cx('ow-srcrow', !on && 'is-off')}>
      <div className="ow-srcrow__name"><SourceGlyph source={source} hasName /></div>
      <div className="ow-srcrow__stat"><span className="ow-srcrow__k">Last synced</span><span className="ow-srcrow__v">{on ? lastSynced || '—' : 'Paused'}</span></div>
      <div className="ow-srcrow__stat"><span className="ow-srcrow__k">Posts today</span><span className="ow-srcrow__v ow-srcrow__num">{postsToday != null ? postsToday : '—'}</span></div>
      <div className="ow-srcrow__health">{on ? <StatusPill status={health ?? 'ok'}>{healthLabel}</StatusPill> : <StatusPill status="idle">Off</StatusPill>}</div>
      <div className="ow-srcrow__toggle">
        {action}
        <Switch aria-label={`Collect from ${(SOURCES[source] ?? SOURCES.linkedin).name}`} isChecked={on} onChange={(v) => { set(v); onToggle?.(v); }} />
      </div>
    </div>
  );
}
