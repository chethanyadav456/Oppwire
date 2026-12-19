import { Icon } from './Icon';
import type { MediaStripProps } from './types';

export function MediaStrip({ items, more, onOpen }: MediaStripProps) {
  return (
    <div className="ow-media">
      {items.map((m, i) => {
        const content = (
          <>
            {m.src ? <img src={m.src} alt={m.alt || ''} /> : <Icon name={m.kind === 'video' ? 'play' : 'image'} size={20} />}
            {m.duration ? <span className="ow-media__dur">{m.duration}</span> : null}
            {m.alt && !m.src ? <span className="ow-sr">{m.alt}</span> : null}
          </>
        );
        // A button gives click, Enter, and Space for free; without onOpen the tile stays inert.
        return onOpen ? (
          <button key={i} type="button" className="ow-media__tile ow-media__tile--action"
            title={m.alt ? `Open original post: ${m.alt}` : 'Open original post'}
            aria-label={m.alt ? `Open original post: ${m.alt}` : 'Open original post'} onClick={onOpen}>
            {content}
          </button>
        ) : (
          <div key={i} className="ow-media__tile" title={m.alt}>{content}</div>
        );
      })}
      {more ? <div className="ow-media__tile ow-media__more" aria-label={`${more} more media items`}>{`+${more}`}</div> : null}
    </div>
  );
}
