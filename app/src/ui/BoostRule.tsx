import { Button } from './Button';
import { cx } from './cx';
import { Icon } from './Icon';
import { Switch } from './Switch';
import type { BoostRuleProps } from './types';

export function BoostRule({ condition, boost = 0, matches, isDisabled: disabled, onToggle, onEdit, onDelete }: BoostRuleProps) {
  return (
    <div className={cx('ow-rule', disabled && 'is-off')}>
      <span className="ow-rule__if">If</span>
      <span className="ow-rule__cond">{condition}</span>
      <Icon name="arrow-right" size={14} />
      <span className={cx('ow-rule__boost', boost < 0 && 'is-neg')}>{(boost > 0 ? '+' : '') + boost}</span>
      <span className="ow-rule__unit">priority</span>
      <span className="ow-card__spacer" />
      {matches != null ? <span className="ow-rule__hits">{`${matches} this week`}</span> : null}
      <Switch aria-label={`Enable rule: ${condition}`} isChecked={!disabled} onChange={onToggle} />
      {onEdit ? <Button variant="ghost" size="sm" isIconOnly icon="pencil" aria-label={`Edit rule: ${condition}`} title="Edit rule" onClick={onEdit} /> : null}
      <Button variant="ghost" size="sm" isIconOnly icon="trash-2" aria-label="Delete rule" title="Delete rule" onClick={onDelete} />
    </div>
  );
}
