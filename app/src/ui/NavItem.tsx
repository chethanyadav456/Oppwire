import { cx } from './cx';
import { Icon } from './Icon';
import type { NavItemProps } from './types';

export function NavItem({ icon, label, count, isActive: active, hasDot: dot, isCollapsed: collapsed, onClick }: NavItemProps) {
  const collapsedLabel = count != null ? `${label}, ${count}` : dot ? `${label}, has updates` : label;
  return (
    <button
      type="button"
      className={cx('ow-nav', active && 'is-active', collapsed && 'is-collapsed')}
      aria-current={active ? 'page' : undefined}
      title={collapsed ? label : undefined}
      aria-label={collapsed ? collapsedLabel : undefined}
      onClick={onClick}
    >
      <Icon name={icon || 'list'} size={16} />
      {collapsed ? null : <span className="ow-nav__label">{label}</span>}
      {!collapsed && count != null ? <span className="ow-nav__count">{count}</span> : null}
      {dot ? <span className="ow-nav__dot" aria-hidden="true" /> : null}
    </button>
  );
}
