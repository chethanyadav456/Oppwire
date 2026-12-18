import { Icon } from './Icon';
import type { MediaStripProps } from './types';

export function MediaStrip({ items, more }: MediaStripProps) {
  return (
    <div className="ow-media">
      {items.map((m, i) => (
        <div key={i} className="ow-media__tile" title={m.alt}>
          {m.src ? <img src={m.src} alt={m.alt || ''} /> : <Icon name={m.kind === 'video' ? 'play' : 'image'} size={20} />}
          {m.duration ? <span className="ow-media__dur">{m.duration}</span> : null}
          {m.alt && !m.src ? <span className="ow-sr">{m.alt}</span> : null}
        </div>
      ))}
      {more ? <div className="ow-media__tile ow-media__more" aria-label={`${more} more media items`}>{`+${more}`}</div> : null}
    </div>
  );
}
