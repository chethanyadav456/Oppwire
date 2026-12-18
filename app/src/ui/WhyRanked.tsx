import { Button } from './Button';
import { CATEGORY_LABEL } from './CategoryChip';
import { PriorityBars } from './PriorityBars';
import { Select } from './Select';
import { Tag } from './Tag';
import type { Category, WhyRankedProps } from './types';

const CATEGORIES = Object.entries(CATEGORY_LABEL).map(([value, label]) => ({ value, label }));

export function WhyRanked({ priority, matched, boosts, classifier, model, confidence, onReclassify, category, taste, onCorrect }: WhyRankedProps) {
  return (
    <dl className="ow-why" style={{ margin: 0 }}>
      <div className="ow-why__row">
        <dt className="ow-why__k">Priority</dt>
        <dd className="ow-why__v" style={{ margin: 0 }}>
          <PriorityBars value={priority} isValueShown />
          {taste ? <span className="ow-why__mono ow-why__faint">{taste > 0 ? '+1, like posts you keep' : '-1, like posts you dismiss'}</span> : null}
        </dd>
      </div>
      {onCorrect && category ? (
        <div className="ow-why__row">
          <dt className="ow-why__k">Wrong?</dt>
          <dd className="ow-why__v" style={{ margin: 0 }}><Select label="Category" options={CATEGORIES} selected={[category]} onChange={([c]) => onCorrect(c as Category)} /></dd>
        </div>
      ) : null}
      <div className="ow-why__row"><dt className="ow-why__k">Matched</dt><dd className="ow-why__v ow-why__tags" style={{ margin: 0 }}>{(matched ?? []).map((m) => <Tag key={m}>{m}</Tag>)}</dd></div>
      {boosts && boosts.length ? (
        <div className="ow-why__row"><dt className="ow-why__k">Boosts</dt><dd className="ow-why__v ow-why__list" style={{ margin: 0 }}>{boosts.map((b) => <span key={b} className="ow-why__mono">{b}</span>)}</dd></div>
      ) : null}
      <div className="ow-why__row">
        <dt className="ow-why__k">Classified by</dt>
        <dd className="ow-why__v" style={{ margin: 0 }}>
          <span className="ow-why__mono">{classifier || 'in-house'}</span>
          {model ? <span className="ow-why__mono ow-why__faint">{model}</span> : null}
          {confidence != null ? <span className="ow-why__mono ow-why__faint">{`${confidence}% confident`}</span> : null}
        </dd>
      </div>
      {onReclassify ? <div className="ow-why__actions"><Button variant="secondary" size="sm" icon="rotate-ccw" onClick={onReclassify}>Reclassify</Button></div> : null}
    </dl>
  );
}
