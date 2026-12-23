import { useState, type ReactNode } from 'react';
import * as UI from '../ui';
import {
  AgendaRow, Banner, BoostRule, BrowserRow, Button, CalendarCell, CategoryChip, Checkbox, ChipInput, CommandPalette, DeadlineChip, DetailPanel,
  Dialog, EmptyState, FeedTable, FilterChip, Icon, Kbd, MediaStrip, NavItem, PairingCode, PostCard, PriorityBars, ProviderCard, RadioGroup,
  SegmentedControl, Select, Skeleton, Slider, SourceGlyph, SourceRow, StatusPill, Stepper, Switch, SyncIndicator, Tabs, Tag, Textarea, TextField,
  Toast, Tooltip, WhyRanked, type FeedRow, type IconName, type DetailPost,
} from '../ui';
import { useTheme } from '../lib/theme';

const desc = 'Teams of 2–4, ₹5L prize pool at T-Hub. Student teams welcome; applications close Friday 23:59 IST.';
const rows: FeedRow[] = [
  { source: 'linkedin', author: 'HackHyd', summary: desc, category: 'opportunity', priority: 5, daysLeft: 3, seenAgo: '2h', isNew: true },
  { source: 'youtube', author: 'Local-first Weekly', summary: 'Walkthrough of CRDT-based sync for desktop apps: Automerge vs Yjs.', category: 'concept', priority: 3, seenAgo: '5h' },
  { source: 'x', author: 'Rust Hyderabad', summary: 'December meetup: async Rust in production and a Tauri plugin deep-dive.', category: 'event', priority: 4, daysLeft: 9, deadlineVerb: 'Starts', seenAgo: '1d' },
  { source: 'instagram', author: 'growth.daily', summary: 'Ten tips to grow your audience this week.', category: 'noise', priority: 1, seenAgo: '2d', dismissed: true },
];
const detail: DetailPost = {
  source: 'linkedin', author: 'HackHyd', seenAgo: '2h', title: 'HackHyd 2027: 48-hour build sprint', category: 'opportunity', priority: 5, daysLeft: 3,
  date: 'Fri 18 Dec, 23:59 IST', summary: desc,
  original: 'We are opening applications for HackHyd 2027.\n48 hours at T-Hub, Hyderabad. Teams of 2–4. Tracks: devtools, security, climate.\nApply by 18 Dec, 23:59 IST. Link in comments.',
  media: [{ kind: 'image', alt: 'Event poster' }, { kind: 'video', alt: 'Teaser', duration: '0:42' }], notes: 'Ask Ravi about teaming up.',
  mediaText: 'Poster: HackHyd 2027, 18-20 Dec at T-Hub. QR code links to the application form.',
  videoText: 'We are back for the third year. Forty-eight hours, three tracks, one big demo night.',
  videoFrom: 'captions' as const,
  why: { matched: ['hackathon', 'hyderabad', 'deadline < 14 days'], boosts: ['deadline < 7 days → +2', 'location: Hyderabad → +1'], classifier: 'in-house', model: 'oppwire-clf v0.3', confidence: 92 },
};
const palette = [
  { label: 'Go to', items: [{ label: 'Today', icon: 'inbox' as IconName, kbd: 'g t' }, { label: 'Feed', icon: 'list' as IconName, kbd: 'g f' }, { label: 'Calendar', icon: 'calendar' as IconName, kbd: 'g c' }] },
  { label: 'Posts', items: [{ label: 'HackHyd 2027: 48-hour build sprint', source: 'linkedin' as const, hint: 'Closes in 3 days' }] },
];

function Item({ name, children }: { name: string; children: ReactNode }) {
  return <section className="sink__item"><div className="overline">{name}</div><div className="sink__stage">{children}</div></section>;
}

/** Interactive expand/collapse demo: the '+N more' button expands the cell to show every event. */
function ExpandableCell() {
  const [expanded, setExpanded] = useState(false);
  return (
    <div style={{ width: 'calc(var(--space-64) * 3)' }}>
      <CalendarCell day={22} isExpanded={expanded} onExpand={() => setExpanded((v) => !v)}
        events={[{ title: 'Grant deadline', category: 'opportunity' }, { title: 'Demo night', category: 'event' }, { title: 'Workshop', category: 'concept' }, { title: 'Newsletter', category: 'news' }, { title: 'Meetup', category: 'event' }]} />
    </div>
  );
}

/** The four states every list screen can be in, switchable in place. */
function ScreenStates() {
  const [state, setState] = useState('empty');
  return (
    <div className="stack stack--sm" style={{ width: '100%' }}>
      <SegmentedControl label="State" size="sm" value={state} onChange={setState}
        options={[{ value: 'empty', label: 'Empty' }, { value: 'loading', label: 'Loading' }, { value: 'offline', label: 'Offline' }, { value: 'error', label: 'Error' }]} />
      {state === 'empty' ? <EmptyState title="You're all caught up" icon="inbox">Nothing needs attention.</EmptyState> : null}
      {state === 'loading' ? <Skeleton count={2} /> : null}
      {state === 'offline' ? <Banner tone="error" title="Backend offline.">Retrying in 12s</Banner> : null}
      {state === 'error' ? <Banner tone="warn" title="LinkedIn extractor degraded.">Some posts may be missing text.</Banner> : null}
    </div>
  );
}

export function KitchenSink() {
  const { theme, setPref } = useTheme();
  const total = Object.keys(UI).filter((k) => /^[A-Z]/.test(k)).length;
  return (
    <div className="sink">
      <div className="sink__bar">
        <span className="title">Kitchen sink</span>
        <span className="mono">{total} components</span>
        <span className="spacer" />
        <SegmentedControl label="Theme" size="sm" value={theme} onChange={(v) => setPref(v as 'dark' | 'light')} options={[{ value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }]} />
      </div>
      <div className="sink__body">
        <Item name="Button"><Button variant="primary">Pair new browser</Button><Button>Test connection</Button><Button variant="ghost">Cancel</Button><Button variant="danger">Revoke</Button><Button icon="bookmark" kbd="s">Save</Button><Button size="sm" icon="x" isIconOnly aria-label="Close" /><Button disabled>Disabled</Button></Item>
        <Item name="Kbd"><Kbd>j</Kbd><Kbd>⌘K</Kbd><Kbd>esc</Kbd></Item>
        <Item name="Icon">{(['briefcase', 'at-sign', 'camera', 'play', 'bookmark', 'check', 'clock', 'calendar', 'inbox', 'cpu', 'key-round', 'refresh-cw'] as IconName[]).map((n) => <Icon key={n} name={n} />)}<Icon name="refresh-cw" isSpinning /></Item>
        <Item name="SourceGlyph"><SourceGlyph source="linkedin" hasName /><SourceGlyph source="x" hasName /><SourceGlyph source="instagram" hasName /><SourceGlyph source="youtube" hasName /><SourceGlyph source="devfolio" hasName /><SourceGlyph source="unstop" hasName /><SourceGlyph source="luma" hasName /></Item>
        <Item name="CategoryChip"><CategoryChip category="opportunity" count={12} /><CategoryChip category="event" /><CategoryChip category="concept" /><CategoryChip category="news" /><CategoryChip category="noise" /></Item>
        <Item name="Tag"><Tag>hackathon</Tag><Tag>hyderabad</Tag><Tag>web3</Tag></Item>
        <Item name="PriorityBars">{([1, 2, 3, 4, 5] as const).map((v) => <PriorityBars key={v} value={v} isValueShown />)}</Item>
        <Item name="DeadlineChip"><DeadlineChip daysLeft={3} /><DeadlineChip daysLeft={6} /><DeadlineChip daysLeft={14} /><DeadlineChip hoursLeft={11} verb="Starts" daysLeft={0} /><DeadlineChip daysLeft={-1} /></Item>
        <Item name="PostCard">
          <PostCard source="linkedin" author="HackHyd" seenAgo="2h" isNew priority={5} category="opportunity" daysLeft={3} tags={['hackathon', 'hyderabad', 'web3']} summary={desc} />
          <PostCard state="hover" source="youtube" author="Local-first Weekly" seenAgo="5h" priority={3} category="concept" tags={['crdt', 'sync']} summary="Walkthrough of CRDT-based sync for desktop apps: Automerge vs Yjs trade-offs, and when a plain SQLite log is enough." />
          <PostCard state="selected" isSaved source="x" author="Rust Hyderabad" seenAgo="1d" priority={4} category="event" daysLeft={9} deadlineVerb="Starts" tags={['rust', 'meetup']} summary="December meetup: async Rust in production and a Tauri plugin deep-dive. Free, 40 seats, RSVP required." />
          <PostCard isCompact source="linkedin" author="HackHyd" seenAgo="2h" priority={5} category="opportunity" daysLeft={3} summary={desc} />
          <PostCard state="dismissed" source="instagram" author="growth.daily" seenAgo="2d" priority={1} category="noise" summary="" />
        </Item>
        <Item name="StatusPill"><StatusPill status="ok" /><StatusPill status="degraded" /><StatusPill status="broken" /><StatusPill status="offline" /><StatusPill status="syncing" /><StatusPill status="idle" /></Item>
        <Item name="ProviderCard"><div role="radiogroup" aria-label="AI provider" className="providers" style={{ width: '100%' }}>
          <ProviderCard name="Off" description="Posts are ranked by the in-house classifier only." icon="radio" isSelected />
          <ProviderCard name="Claude subscription" description="Uses the Claude Code CLI on this machine." icon="cpu" meta="claude-haiku" status="ok" />
          <ProviderCard name="Anthropic API key" description="Post text is sent to Anthropic." icon="key-round" status="broken" statusLabel="No key" />
        </div></Item>
        <Item name="TextField"><TextField label="Model" defaultValue="claude-haiku-5-5" isMono /><TextField label="API key" isMasked defaultValue="sk-ant-example" hint="Stored in OS keychain" /><TextField label="Base URL" error="Base URL must start with http:// or https://" defaultValue="localhost" /></Item>
        <Item name="Switch"><Switch label="Collect from LinkedIn" isDefaultChecked /><Switch label="Off" /><Switch label="Disabled" isDisabled /></Item>
        <Item name="Banner"><div className="stack--sm stack" style={{ width: '100%' }}><Banner tone="error" title="Backend offline.">Retrying in 12s</Banner><Banner tone="warn" title="LinkedIn extractor degraded.">Some posts may be missing text.</Banner><Banner tone="info" title="Sync in progress.">Checking 4 sources</Banner><Banner tone="ok" title="Browser paired.">Chrome on this device</Banner></div></Item>
        <Item name="Toast"><Toast title="Post dismissed" action={<Button variant="ghost" size="sm">Undo</Button>} onClose={() => {/* empty */}} /><Toast tone="ok" title="Browser paired">Chrome on MacBook Pro</Toast><Toast tone="error" title="Not logged in">Run `claude login` on this machine.</Toast></Item>
        <Item name="EmptyState"><EmptyState title="You're all caught up" icon="inbox">Nothing needs attention. New posts appear here as they arrive.</EmptyState></Item>
        <Item name="NavItem"><div style={{ width: 'var(--sidebar-width)' }}><NavItem icon="inbox" label="Today" isActive count={4} /><NavItem icon="list" label="Feed" /><NavItem icon="calendar" label="Calendar" hasDot /></div><NavItem icon="inbox" label="Today" isCollapsed isActive /></Item>
        <Item name="SegmentedControl"><SegmentedControl label="View" defaultValue="list" options={[{ value: 'list', icon: 'list', title: 'List' }, { value: 'table', icon: 'table-2', title: 'Table' }]} /><SegmentedControl label="Month or agenda" size="sm" options={[{ value: 'month', label: 'Month' }, { value: 'agenda', label: 'Agenda' }]} /></Item>
        <Item name="Tabs"><Tabs label="Detail" items={[{ value: 'a', label: 'Summary' }, { value: 'b', label: 'Original' }, { value: 'c', label: 'Notes', count: 1 }]} /></Item>
        <Item name="Select"><div style={{ minHeight: 'calc(var(--space-64) * 3)' }}><Select label="Source" icon="filter" isDefaultOpen isMultiple defaultSelected={['linkedin']} options={[{ value: 'linkedin', label: 'LinkedIn', meta: 42, leading: <SourceGlyph source="linkedin" /> }, { value: 'x', label: 'X', meta: 18, leading: <SourceGlyph source="x" /> }, { value: 'youtube', label: 'YouTube', meta: 6, leading: <SourceGlyph source="youtube" /> }]} /></div><Select label="Category" options={[{ value: 'opportunity', label: 'Opportunity' }]} /></Item>
        <Item name="FilterChip"><FilterChip icon="clock" isDefaultPressed>Has deadline</FilterChip><FilterChip icon="bookmark">Saved</FilterChip></Item>
        <Item name="FeedTable"><FeedTable rows={rows} selectedIndex={0} /></Item>
        <Item name="Tooltip"><div style={{ paddingTop: 'var(--space-40)' }}><Tooltip isOpen content="Save" kbd="s"><Button variant="ghost" size="sm" isIconOnly icon="bookmark" aria-label="Save" /></Tooltip></div></Item>
        <Item name="Slider"><div style={{ width: 'calc(var(--space-64) * 5)' }}><Slider label="Priority threshold" min={1} max={5} defaultValue={3} hint="Posts below this priority are hidden." /></div><div style={{ width: 'calc(var(--space-64) * 5)' }}><Slider label="Confidence" min={0} max={100} defaultValue={60} format={(v) => `${v}%`} /></div></Item>
        <Item name="CalendarCell"><div style={{ width: 'calc(var(--space-64) * 3)' }}><CalendarCell day={18} isToday events={[{ title: 'HackHyd closes', category: 'opportunity', time: '23:59' }, { title: 'Rust meetup', category: 'event' }]} /></div><div style={{ width: 'calc(var(--space-64) * 3)' }}><CalendarCell day={31} isOutside /></div><div style={{ width: 'calc(var(--space-64) * 3)' }}><CalendarCell day={20} isSelected events={[{ title: 'a', category: 'news' }, { title: 'b', category: 'concept' }, { title: 'c', category: 'event' }, { title: 'd', category: 'noise' }]} /></div><ExpandableCell /></Item>
        <Item name="AgendaRow"><div style={{ width: '100%' }}><AgendaRow date="Fri 18 Dec" time="23:59" title="HackHyd 2027 applications" category="opportunity" source="linkedin" location="T-Hub, Hyderabad" daysLeft={3} /><AgendaRow isSelected date="Sat 19 Dec" time="10:00" title="Rust Hyderabad December meetup" category="event" source="x" location="Gachibowli" daysLeft={9} verb="Starts" /></div></Item>
        <Item name="PairingCode"><PairingCode code="482913" secondsLeft={247} steps={['Install the Oppwire extension.', 'Open its options page.', 'Enter this code.']} /><PairingCode code="482913" secondsLeft={42} /><PairingCode code="482913" secondsLeft={0} /></Item>
        <Item name="Stepper"><Stepper steps={['Welcome', 'Install & pair', 'Pick interests', 'AI provider']} current={1} /></Item>
        <Item name="CommandPalette"><CommandPalette groups={palette} /></Item>
        <Item name="SourceRow"><div style={{ width: '100%' }}><SourceRow source="linkedin" lastSynced="2h ago" postsToday={14} /><SourceRow source="x" lastSynced="1d ago" postsToday={3} health="degraded" /><SourceRow source="youtube" isDefaultEnabled={false} /><SourceRow source="devfolio" lastSynced="1h ago" postsToday={8} /></div></Item>
        <Item name="BrowserRow"><div style={{ width: '100%' }}><BrowserRow name="Chrome on MacBook Pro" meta="Paired 3 Dec" isOnline isCurrent /><BrowserRow name="Brave on Linux desktop" meta="Paired 28 Nov" lastSeen="2d ago" /><BrowserRow name="Edge" meta="Paired 1 Nov" lastSeen="3w ago" isDefaultConfirming /></div></Item>
        <Item name="SyncIndicator"><SyncIndicator state="idle" detail="2m ago" /><SyncIndicator state="syncing" /><SyncIndicator state="queued" count={12} /><SyncIndicator state="offline" /></Item>
        <Item name="ChipInput"><div style={{ width: 'calc(var(--space-64) * 7)' }}><ChipInput label="Keywords" defaultValue={['hackathon', 'grant', 'internship']} hint="Press Enter to add." /></div><div style={{ width: 'calc(var(--space-64) * 7)' }}><ChipInput label="Blocked keywords" tone="block" defaultValue={['giveaway']} /></div></Item>
        <Item name="BoostRule"><div style={{ width: '100%' }}><BoostRule condition="location is Hyderabad" boost={1} matches={7} /><BoostRule condition="author is growth.daily" boost={-2} isDisabled /></div></Item>
        <Item name="Checkbox"><Checkbox label="Notify me before deadlines" hint="One day before." isDefaultChecked /><Checkbox label="Disabled" isDisabled /></Item>
        <Item name="RadioGroup"><RadioGroup label="Theme" defaultValue="dark" options={[{ value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }, { value: 'system', label: 'System', hint: 'Follows your operating system.' }]} /></Item>
        <Item name="Textarea"><div style={{ width: 'calc(var(--space-64) * 7)' }}><Textarea label="Notes" placeholder="Only you see these." /></div></Item>
        <Item name="MediaStrip"><MediaStrip items={[{ kind: 'image', alt: 'Event poster' }, { kind: 'video', alt: 'Teaser', duration: '0:42' }]} more={3} /></Item>
        <Item name="WhyRanked"><WhyRanked priority={5} matched={['hackathon', 'hyderabad']} boosts={['deadline < 7 days → +2']} classifier="in-house" model="oppwire-clf v0.3" confidence={92} onReclassify={() => {/* empty */}} /><WhyRanked priority={4} category="event" taste={1} matched={['meetup']} classifier="in-house" confidence={71} onReclassify={() => {/* empty */}} onCorrect={() => {/* empty */}} /></Item>
        <Item name="DetailPanel"><DetailPanel post={detail} /></Item>
        <Item name="Dialog"><div style={{ width: '100%' }}><Dialog isContained title="Pair new browser" description="Enter the code in the extension options." footer={<><Button variant="ghost">Cancel</Button><Button variant="primary">Done</Button></>}><PairingCode code="482913" secondsLeft={200} /></Dialog></div></Item>
        <Item name="Screen states"><ScreenStates /></Item>
        <Item name="Skeleton"><div style={{ width: '100%' }}><Skeleton count={2} /><Skeleton kind="row" count={3} /></div></Item>
      </div>
    </div>
  );
}
