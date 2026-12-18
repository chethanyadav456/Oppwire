import { Button } from './Button';
import { cx } from './cx';
import type { PairingCodeProps } from './types';

export function PairingCode({ code, secondsLeft, totalSeconds = 300, steps, onCopy, onRegenerate }: PairingCodeProps) {
  const left = Math.max(0, secondsLeft ?? totalSeconds);
  const expired = left === 0;
  const mm = Math.floor(left / 60);
  const ss = left % 60;
  const c = String(code ?? '');
  const tone = expired ? 'expired' : left <= 60 ? 'warn' : 'ok';
  return (
    <div className={cx('ow-pair', `ow-pair--${tone}`)}>
      <div className="ow-pair__label">Pairing code</div>
      <div className="ow-pair__code" aria-label={`Pairing code ${c.split('').join(' ')}`}><span>{c.slice(0, 3)}</span><span>{c.slice(3)}</span></div>
      <div className="ow-pair__timer">
        <div className="ow-pair__track"><div className="ow-pair__fill" style={{ width: `${(left / totalSeconds) * 100}%` }} /></div>
        <span className="ow-pair__left">{expired ? 'Expired' : `Expires in ${mm}:${ss < 10 ? '0' : ''}${ss}`}</span>
      </div>
      {expired ? <span className="ow-sr" role="status">Pairing code expired. Request a new code.</span> : null}
      <div className="ow-pair__actions">
        {expired ? <Button variant="primary" size="sm" icon="refresh-cw" onClick={onRegenerate}>New code</Button>
          : <Button variant="secondary" size="sm" icon="copy" onClick={onCopy}>Copy code</Button>}
        {expired ? null : <Button variant="ghost" size="sm" onClick={onRegenerate}>New code</Button>}
      </div>
      {steps && steps.length ? (
        <ol className="ow-pair__steps">{steps.map((s, i) => <li key={s}><span className="ow-pair__n">{i + 1}</span><span>{s}</span></li>)}</ol>
      ) : null}
    </div>
  );
}
