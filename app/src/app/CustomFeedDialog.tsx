import { useState } from 'react';
import type { CustomFeed, OpportunityKind } from '../data/types';
import { ALL_KINDS, FEED_ICONS, KIND_NAMES, feedIcon } from '../lib/customFeeds';
import { ALL_SOURCES, SOURCE_NAMES } from '../lib/sources';
import { Button } from '../ui/Button.tsx';
import { Dialog } from '../ui/Dialog.tsx';
import { Icon } from '../ui/Icon.tsx';
import { Select } from '../ui/Select.tsx';
import { SourceGlyph } from '../ui/SourceGlyph.tsx';
import { Switch } from '../ui/Switch.tsx';
import { TextField } from '../ui/TextField.tsx';
import type { Category, IconName, Source } from '../ui/types.ts';

const CATEGORIES: { value: Category; label: string }[] = ['opportunity', 'event', 'concept', 'news', 'noise'].map((c) => ({
  value: c as Category, label: c[0].toUpperCase() + c.slice(1),
}));

interface Props {
  feed: CustomFeed;
  isNew: boolean;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
  onClose: () => void;
  onSave: (feed: CustomFeed) => void;
  onDelete?: (id: string) => void;
  onMove?: (id: string, delta: -1 | 1) => void;
}

/** Editor for one sidebar feed. Empty source, category and kind lists mean "all" for that dimension. */
export function CustomFeedDialog({ feed, isNew, canMoveUp, canMoveDown, onClose, onSave, onDelete, onMove }: Props) {
  const [name, setName] = useState(feed.name);
  const [icon, setIcon] = useState<IconName>(feedIcon(feed.icon));
  const [sources, setSources] = useState<Source[]>(feed.sources);
  const [categories, setCategories] = useState<Category[]>(feed.categories);
  const [kinds, setKinds] = useState<OpportunityKind[]>(feed.kinds);
  const [query, setQuery] = useState(feed.query);
  const [hasDeadline, setHasDeadline] = useState(feed.has_deadline);
  const [confirming, setConfirming] = useState(false);
  const formId = `custom-feed-${feed.id}`;
  const valid = !!name.trim();

  const submit = () => {
    if (!valid) return;
    onSave({ ...feed, name: name.trim(), icon, sources, categories, kinds, query: query.trim(), has_deadline: hasDeadline });
  };

  return (
    <Dialog size="sm" title={isNew ? 'Add custom feed' : `Edit ${feed.name}`}
      description="Choose what belongs in this feed. A list left empty includes everything for that dimension."
      onClose={onClose}
      footer={<>
        {isNew ? null : (
          <span className="dialog-tools">
            <Button variant="secondary" size="sm" icon="chevron-up" isIconOnly aria-label="Move feed up" disabled={!canMoveUp} onClick={() => onMove?.(feed.id, -1)} />
            <Button variant="secondary" size="sm" icon="chevron-down" isIconOnly aria-label="Move feed down" disabled={!canMoveDown} onClick={() => onMove?.(feed.id, 1)} />
            <Button variant="danger" size="sm" icon="trash-2" onClick={() => (confirming ? onDelete?.(feed.id) : setConfirming(true))}>{confirming ? 'Confirm delete' : 'Delete'}</Button>
          </span>
        )}
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button type="submit" form={formId} variant="primary" disabled={!valid}>{isNew ? 'Add feed' : 'Save feed'}</Button>
      </>}>
      <form id={formId} className="form" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <TextField label="Name" value={name} maxLength={48} placeholder="Hackathons" onChange={(e) => { setName(e.target.value); setConfirming(false); }} />
        <Select label="Icon" selected={[icon]} onChange={(v) => setIcon(feedIcon(v[0]))}
          options={FEED_ICONS.map((i) => ({ value: i.value, label: i.label, leading: <Icon name={i.value} /> }))} />
        <Select label="Sources" icon="globe" isMultiple selected={sources} onChange={(v) => setSources(v as Source[])}
          options={ALL_SOURCES.map((s) => ({ value: s, label: SOURCE_NAMES[s], leading: <SourceGlyph source={s} /> }))} />
        <Select label="Categories" icon="tag" isMultiple selected={categories} onChange={(v) => setCategories(v as Category[])} options={CATEGORIES} />
        <Select label="Kinds" icon="trophy" isMultiple selected={kinds} onChange={(v) => setKinds(v as OpportunityKind[])}
          options={ALL_KINDS.map((k) => ({ value: k, label: KIND_NAMES[k] }))} />
        <TextField label="Text contains" value={query} maxLength={100} placeholder="ai agents" onChange={(e) => setQuery(e.target.value)}
          hint="Optional. Matches items containing this phrase in the title, summary, text, author, location or tags." />
        <Switch label="Only posts with a deadline or start time" isChecked={hasDeadline} onChange={setHasDeadline} />
        <p className="body-sm screen__sub">Kinds are exact for Devfolio, Unstop and Luma listings. Social posts match them through explicit words such as hackathon, hiring or workshop.</p>
      </form>
    </Dialog>
  );
}
