import { forwardRef, useId, useState } from 'react';
import { copyText } from '../lib/clipboard';
import { Button } from './Button';
import { CategoryChip } from './CategoryChip';
import { cx } from './cx';
import { DeadlineChip } from './DeadlineChip';
import { Icon } from './Icon';
import { MediaStrip } from './MediaStrip';
import { SourceGlyph } from './SourceGlyph';
import { Tabs } from './Tabs';
import { LocationTag } from './Tag';
import { Textarea } from './Textarea';
import { Tooltip } from './Tooltip';
import { WhyRanked } from './WhyRanked';
import type { DetailPanelProps, ToastMessage } from './types';

/** Copies the post link and reports success or failure through the app toast. */
export function CopyLinkButton({ url, onToast }: { url?: string | null; onToast?: (t: ToastMessage) => void }) {
  return (
    <Button variant="secondary" size="sm" icon="copy" onClick={() => void copyText(url, (t) => onToast?.(t))}>
      Copy link
    </Button>
  );
}

export const DetailPanel = forwardRef<HTMLElement, DetailPanelProps>(function DetailPanel(
  { post, defaultTab = 'summary', isOverlay: overlay, onClose, onOpen, onSave, onDone, onDismiss, onReclassify, onCorrect, onNotesChange, onToast },
  ref,
) {
  const [tab, setTab] = useState<string>(defaultTab);
  // Kept here as well as in the store, so switching tabs and back shows what was typed.
  const [notes, setNotes] = useState(post.notes ?? '');
  const idPrefix = useId();
  const Subhead = post.title ? 'h3' : 'h2';
  let body;
  if (tab === 'original') {
    body = (
      <div className="ow-detail__original">
        {(post.original ?? '').split('\n').map((l, i) => <p key={i}>{l}</p>)}
        {post.mediaText ? <><Subhead className="overline">From image</Subhead>{post.mediaText.split('\n').map((l, i) => <p key={i}>{l}</p>)}</> : null}
        {post.mediaFailed ? <p>Couldn't read the image.</p> : null}
        {post.videoText ? <><Subhead className="overline">{post.videoFrom === 'captions' ? 'From captions' : 'From speech'}</Subhead>{post.videoText.split('\n').map((l, i) => <p key={i}>{l}</p>)}</> : null}
        {post.videoFailed ? <p>Couldn't read the video.</p> : null}
        {post.media ? <MediaStrip items={post.media} more={post.moreMedia} onOpen={onOpen} /> : null}
      </div>
    );
  } else if (tab === 'why') {
    body = <WhyRanked onReclassify={onReclassify ?? (() => {/* empty */})} {...(post.why ?? {/* empty */})} priority={post.priority} category={post.category} onCorrect={onCorrect} />;
  } else if (tab === 'notes') {
    body = <Textarea label="Notes" placeholder="Only you see these. Saved as you type." value={notes} rows={5}
      onChange={(e) => { setNotes(e.target.value); onNotesChange?.(e.target.value); }} />;
  } else {
    body = (
      <div className="ow-detail__summary">
        <p>{post.summary}</p>
        {post.media ? <MediaStrip items={post.media} more={post.moreMedia} onOpen={onOpen} /> : null}
        {post.why ? (
          <div className="ow-detail__whyline">
            <Icon name="info" size={14} />
            <span>{`Matched: ${(post.why.matched ?? []).join(', ')} · ${post.why.classifier || 'in-house'}${post.why.confidence != null ? ` · ${post.why.confidence}%` : ''}`}</span>
          </div>
        ) : null}
      </div>
    );
  }
  return (
    <aside ref={ref} tabIndex={-1} className={cx('ow-detail', overlay && 'ow-detail--overlay')} aria-label="Post detail">
      <header className="ow-detail__head">
        <SourceGlyph source={post.source} />
        <span className="ow-detail__author">{post.author}</span>
        <span className="ow-card__seen">{post.seenAgo ? `seen ${post.seenAgo} ago` : ''}</span>
        <span className="ow-card__spacer" />
        <Tooltip content="Close panel" kbd="esc" side="bottom"><Button variant="ghost" size="sm" isIconOnly icon="x" aria-label="Close panel (esc)" onClick={onClose} /></Tooltip>
      </header>
      <div className="ow-detail__titlebox">
        {post.title ? <h2 className="ow-detail__title">{post.title}</h2> : null}
        <div className="ow-card__meta">
          <CategoryChip category={post.category} />
          {post.daysLeft != null || post.hoursLeft != null || post.minutesLeft != null ? <DeadlineChip daysLeft={post.daysLeft} hoursLeft={post.hoursLeft} minutesLeft={post.minutesLeft} verb={post.deadlineVerb} date={post.date} /> : null}
          {post.location ? <LocationTag>{post.location}</LocationTag> : null}
          {post.date ? <span className="ow-detail__date">{post.date}</span> : null}
        </div>
      </div>
      <div className="ow-detail__actions">
        <Button variant="primary" size="sm" icon="external-link" kbd="o" onClick={onOpen}>Open original</Button>
        <CopyLinkButton url={post.url} onToast={onToast} />
        <Button variant="secondary" size="sm" icon={post.isSaved ? 'bookmark-check' : 'bookmark'} kbd="s" aria-pressed={post.isSaved ? 'true' : 'false'} onClick={onSave}>{post.isSaved ? 'Saved' : 'Save'}</Button>
        <Button variant="secondary" size="sm" icon="check" kbd="e" onClick={onDone}>Done</Button>
        <Button variant="ghost" size="sm" icon="x" kbd="d" onClick={onDismiss}>Dismiss</Button>
      </div>
      <div className="ow-detail__tabs">
        <Tabs idPrefix={idPrefix} label="Post detail" value={tab} onChange={setTab} items={[
          { value: 'summary', label: 'Summary' }, { value: 'original', label: 'Original' }, { value: 'why', label: 'Why this ranked' },
          { value: 'notes', label: 'Notes', count: notes ? 1 : undefined },
        ]} />
      </div>
      <div id={`${idPrefix}-panel`} role="tabpanel" aria-labelledby={`${idPrefix}-tab-${tab}`} className="ow-detail__body">{body}</div>
    </aside>
  );
});
