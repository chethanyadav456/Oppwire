import { Icon } from './Icon';
import type { TagProps } from './types';

export function Tag({ children }: TagProps) {
  return <span className="ow-tag">{children}</span>;
}

export function LocationTag({ children }: { children: string }) {
  return (
    <span className="ow-tag ow-tag--location" title={children}>
      <Icon name="map-pin" size={12} />
      <span>{children}</span>
    </span>
  );
}
