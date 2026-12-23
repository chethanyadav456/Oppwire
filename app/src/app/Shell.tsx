import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as backend from '../data/backend';
import { useStore } from '../data/store';
import type { CustomFeed } from '../data/types';
import { detailPost } from '../data/view';
import { relAgo, until } from '../lib/time';
import { SOURCE_NAMES } from '../lib/sources';
import { downloadText, postsToCSV, postsToICS, postsToJSON, postsToMarkdown } from '../lib/export';
import { getSetting, setSetting } from '../lib/settings';
import { shouldResumeOnBlur } from '../lib/toastQueue';
import { useMedia } from '../lib/useMedia';
import { showUpdate } from '../lib/update';
import { useTheme } from '../lib/theme';
import { customFeedId, customRoute, emptyCustomFeed, feedIcon, matchesCustomFeed } from '../lib/customFeeds';
import logoDark from '../assets/oppwire-horizontal-on-dark.svg';
import logoLight from '../assets/oppwire-horizontal.svg';
import symbol from '../assets/oppwire-symbol.svg';
import { Banner, Button, CommandPalette, DetailPanel, Dialog, Kbd, NavItem, SyncIndicator, Toast, type CommandItem, type IconName } from '../ui';
import { AiSettings } from '../screens/AiSettings';
import { Calendar } from '../screens/Calendar';
import { Feed } from '../screens/Feed';
import { Onboarding } from '../screens/Onboarding';
import { Preferences } from '../screens/Preferences';
import { Sources } from '../screens/Sources';
import { Today } from '../screens/Today';
import { openOriginal, usePostActions } from './actions';
import { CustomFeedDialog } from './CustomFeedDialog';
import { useVisiblePosts } from './hooks';
import type { BuiltInRoute, Route } from './routes';
import { useSelection } from './selection';
import { useNotifications } from './useNotifications';
import { useUpdate } from './useUpdate';
import { useKeymap } from './useKeymap';

const NAV: { route: Route; label: string; icon: IconName }[] = [
  { route: 'today', label: 'Today', icon: 'inbox' }, { route: 'feed', label: 'Feed', icon: 'list' },
  { route: 'calendar', label: 'Calendar', icon: 'calendar' }, { route: 'saved', label: 'Saved', icon: 'bookmark' },
];
const NAV_LOWER: typeof NAV = [
  { route: 'sources', label: 'Sources & Sync', icon: 'refresh-cw' }, { route: 'ai', label: 'AI Settings', icon: 'cpu' }, { route: 'prefs', label: 'Preferences', icon: 'sliders-horizontal' },
];
const WIDE = '(min-width: 1360px)';
const stamp = () => new Date().toISOString().slice(0, 10);

export function Shell() {
  const [route, setRoute] = useState<Route>(() => (getSetting('onboarded', false) ? 'today' : 'onboarding'));
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [feedDialog, setFeedDialog] = useState<{ feed: CustomFeed; isNew: boolean } | null>(null);
  const mainRef = useRef<HTMLElement>(null);
  const detailRef = useRef<HTMLElement>(null);
  const prevDetailOpen = useRef(false);
  const wide = useMedia(WIDE);
  const [override, setOverride] = useState<boolean | null>(null);
  useEffect(() => setOverride(null), [wide]); // crossing the breakpoint hands control back to the window width
  const collapsed = override ?? !wide;

  const { theme, setPref } = useTheme();
  const store = useStore();
  const { all, open, dismissed } = useVisiblePosts();
  const sel = useSelection();
  const act = usePostActions();
  const update = useUpdate();
  useNotifications();
  const selected = all.find((p) => p.id === sel.selectedId) ?? dismissed.find((p) => p.id === sel.selectedId) ?? null;

  const go = (r: Route) => { sel.select(null); sel.closeDetail(); setRoute(r); };
  const goAndFocus = (r: Route) => { go(r); requestAnimationFrame(() => mainRef.current?.focus()); };
  const customId = customFeedId(route);
  const activeCustom = customId ? store.customFeeds.find((f) => f.id === customId) ?? null : null;
  useEffect(() => {
    if (customId && !store.customFeeds.some((f) => f.id === customId)) setRoute('feed');
  }, [customId, store.customFeeds]);

  const customCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const feed of store.customFeeds) counts.set(feed.id, all.filter((p) => matchesCustomFeed(p, feed)).length);
    return counts;
  }, [all, store.customFeeds]);

  const saveFeed = (feed: CustomFeed, isNew: boolean) => {
    void store.saveCustomFeed(feed).then(() => {
      setFeedDialog(null);
      store.toast({ title: isNew ? 'Custom feed added' : 'Custom feed saved', tone: 'ok' });
      if (isNew) goAndFocus(customRoute(feed.id));
    }).catch((e: Error) => store.toast({ title: 'Could not save custom feed', body: e.message, tone: 'error' }));
  };
  const deleteFeed = (id: string) => {
    void store.deleteCustomFeed(id).then(() => {
      setFeedDialog(null);
      if (customId === id) go('feed');
      store.toast({ title: 'Custom feed deleted', tone: 'ok' });
    }).catch((e: Error) => store.toast({ title: 'Could not delete custom feed', body: e.message, tone: 'error' }));
  };
  const moveFeed = (id: string, delta: -1 | 1) => {
    void store.moveCustomFeed(id, delta).catch((e: Error) => store.toast({ title: 'Could not reorder custom feeds', body: e.message, tone: 'error' }));
  };
  useEffect(() => { if (selected && !store.flags[selected.id]?.seen && sel.detailOpen) store.setFlag(selected.id, { seen: true }); }, [selected?.id, sel.detailOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const opened = sel.detailOpen && !prevDetailOpen.current;
    prevDetailOpen.current = sel.detailOpen;
    if (opened && selected) {
      requestAnimationFrame(() => detailRef.current?.focus());
    }
  }, [sel.detailOpen, selected]);

  useKeymap({
    move: sel.move, open: sel.openSelected, save: () => selected && act.save(selected),
    dismiss: () => selected && (store.flags[selected.id]?.dismissed ? act.restore(selected) : act.dismiss(selected)),
    done: () => selected && act.done(selected), openOriginal: () => selected && act.open(selected),
    palette: () => setPaletteOpen((o) => !o), goto: goAndFocus, toggleSidebar: () => setOverride(!collapsed),
    help: () => setShortcutsOpen(true),
    escape: () => {
      if (paletteOpen) { setPaletteOpen(false); return true; }
      if (sel.detailOpen) { sel.closeDetail(); return true; }
      return false;
    },
  }, route !== 'onboarding');

  // One banner at a time, most severe first.
  const banner = useMemo(() => {
    if (store.connection === 'offline') return { tone: 'error' as const, title: store.retryIn ? `Backend offline. Retrying in ${store.retryIn}s` : 'Backend could not start', body: store.backendError ?? undefined };
    const bad = store.sources.find((s) => s.enabled && s.health !== 'ok');
    if (bad) {
      const name = SOURCE_NAMES[bad.source];
      return { tone: 'warn' as const, title: `${name} extractor ${bad.health === 'broken' ? 'broken' : 'degraded'}.`, body: 'Some posts may be missing text.', to: 'sources' as Route, cta: 'Open Sources & Sync' };
    }
    if (store.aiError) return { tone: 'error' as const, title: 'AI provider error.', body: store.aiError, to: 'ai' as Route, cta: 'Open AI Settings' };
    return null;
  }, [store.connection, store.retryIn, store.backendError, store.sources, store.aiError]);

  const lastSeen = all.length ? relAgo(all.map((p) => p.seenAt).sort().at(-1)) : null;
  const syncState = store.connection === 'offline' ? 'offline' : 'idle';

  const paletteGroups = useMemo(() => {
    const nav: CommandItem[] = [...NAV, ...NAV_LOWER].map((n) => ({ label: n.label, icon: n.icon, kbd: ({ today: 'g t', feed: 'g f', calendar: 'g c', saved: 'g s' } as Record<string, string>)[n.route], onRun: () => goAndFocus(n.route) }));
    const actions: CommandItem[] = [
      { label: 'Switch to light theme', icon: 'sun', onRun: () => setPref('light') },
      { label: 'Switch to dark theme', icon: 'moon', onRun: () => setPref('dark') },
      { label: 'Use system theme', icon: 'monitor', onRun: () => setPref('system') },
      { label: collapsed ? 'Show sidebar' : 'Hide sidebar', icon: 'chevron-left', kbd: '⌘\\', onRun: () => setOverride(!collapsed) },
      { label: 'Keyboard shortcuts', icon: 'command', kbd: '?', onRun: () => setShortcutsOpen(true) },
      { label: 'Export posts as Markdown', icon: 'download', onRun: () => downloadText(`oppwire-posts-${stamp()}.md`, postsToMarkdown(all), 'text/markdown') },
      { label: 'Export posts as CSV', icon: 'download', onRun: () => downloadText(`oppwire-posts-${stamp()}.csv`, postsToCSV(all), 'text/csv') },
      { label: 'Export posts as JSON', icon: 'download', onRun: () => downloadText(`oppwire-posts-${stamp()}.json`, postsToJSON(all), 'application/json') },
      { label: 'Export deadlines as .ics', icon: 'calendar', onRun: () => downloadText(`oppwire-deadlines-${stamp()}.ics`, postsToICS(all), 'text/calendar') },
      { label: 'Pair new browser', icon: 'plug', onRun: () => goAndFocus('sources') },
      { label: 'Show onboarding', icon: 'info', onRun: () => { setRoute('onboarding'); requestAnimationFrame(() => mainRef.current?.focus()); } },
    ];
    if (selected) {
      actions.push(
        { label: `Save "${(selected.title ?? selected.summary).slice(0, 40)}"`, icon: 'bookmark', kbd: 's', onRun: () => act.save(selected) },
        { label: `Dismiss "${(selected.title ?? selected.summary).slice(0, 40)}"`, icon: 'x', kbd: 'd', onRun: () => act.dismiss(selected) },
        { label: `Mark done "${(selected.title ?? selected.summary).slice(0, 40)}"`, icon: 'check', kbd: 'e', onRun: () => act.done(selected) },
      );
    }
    const posts: CommandItem[] = all.slice(0, 20).map((p) => ({ label: p.title ?? `${p.author}: ${p.summary.slice(0, 60)}`, source: p.source, hint: p.author, onRun: () => { go('feed'); sel.select(p.id, true); } }));
    const custom: CommandItem[] = store.customFeeds.map((f) => ({ label: f.name, icon: feedIcon(f.icon), onRun: () => goAndFocus(customRoute(f.id)) }));
    return [{ label: 'Go to', items: nav }, ...(custom.length ? [{ label: 'Custom feeds', items: custom }] : []), { label: 'Actions', items: actions }, { label: 'Posts', items: posts }];
  }, [all, selected, collapsed]); // eslint-disable-line react-hooks/exhaustive-deps

  if (route === 'onboarding') {
    return (
      <>
        <div className="app">
          <a className="skip-link" href="#main-content" onClick={(e) => { e.preventDefault(); mainRef.current?.focus(); }}>Skip to main content</a>
          <div className="titlebar" data-tauri-drag-region />
          <main id="main-content" ref={mainRef} tabIndex={-1} className="main">
            <div className="column"><div className="content"><Onboarding onDone={() => { setSetting('onboarded', true); goAndFocus('today'); }} /></div></div>
          </main>
        </div>
        <Toasts />
      </>
    );
  }

  const needs = open.filter((p) => p.deadline && p.priority >= 3 && (until(p.deadline)?.daysLeft ?? -1) >= 0).length;
  // Counted from the posts the Saved screen can show, so dismissed, blocked or hidden-source posts are left out.
  const saved = all.filter((p) => store.flags[p.id]?.saved).length;
  const screens: Record<BuiltInRoute, ReactNode> = {
    today: <Today go={go} />, feed: <Feed key="feed" />, calendar: <Calendar />, saved: <Feed key="saved" isSavedOnly />,
    sources: <Sources />, ai: <AiSettings />, prefs: <Preferences />, onboarding: null,
  };
  const screen = customId
    ? activeCustom ? <Feed key={`${activeCustom.id}:${JSON.stringify(activeCustom)}`} customFeed={activeCustom} /> : null
    : screens[route as BuiltInRoute];
  const panel = selected && sel.detailOpen;

  return (
    <div className="app">
      <a className="skip-link" href="#main-content" onClick={(e) => { e.preventDefault(); mainRef.current?.focus(); }}>Skip to main content</a>
      <div className="titlebar" data-tauri-drag-region>
        <SyncIndicator state={syncState} detail={syncState === 'idle' && lastSeen ? `${lastSeen} ago` : undefined} title="Open Sources & Sync" onClick={() => goAndFocus('sources')} />
      </div>
      <div className="shell">
        <nav className={`sidebar${collapsed ? ' sidebar--collapsed' : ''}`} aria-label="Main">
          <div className="sidebar__logo"><img src={collapsed ? symbol : theme === 'dark' ? logoDark : logoLight} alt="Oppwire" /></div>
          {NAV.map((n) => <NavItem key={n.route} icon={n.icon} label={n.label} isCollapsed={collapsed} isActive={route === n.route}
            count={n.route === 'today' && needs ? needs : n.route === 'saved' ? saved || undefined : undefined} onClick={() => go(n.route)} />)}
          <div className="sidebar__custom">
            {collapsed ? (
              <NavItem icon="plus" label="Add custom feed" isCollapsed onClick={() => setFeedDialog({ feed: emptyCustomFeed(), isNew: true })} />
            ) : (
              <div className="sidebar__custom-head">
                <span className="overline">Custom feeds</span>
                <Button variant="ghost" size="sm" icon="plus" isIconOnly aria-label="Add custom feed" onClick={() => setFeedDialog({ feed: emptyCustomFeed(), isNew: true })} />
              </div>
            )}
            {store.customFeeds.map((feed) => (
              <div className="sidebar__feed" key={feed.id}>
                <NavItem icon={feedIcon(feed.icon)} label={feed.name} isCollapsed={collapsed} isActive={customId === feed.id}
                  count={collapsed ? undefined : customCounts.get(feed.id) || undefined} onClick={() => go(customRoute(feed.id))} />
                {collapsed ? null : (
                  <Button variant="ghost" size="sm" icon="pencil" isIconOnly aria-label={`Edit ${feed.name}`}
                    onClick={() => setFeedDialog({ feed, isNew: false })} />
                )}
              </div>
            ))}
          </div>
          <div className="sidebar__gap" />
          {NAV_LOWER.map((n) => <NavItem key={n.route} icon={n.icon} label={n.label} isCollapsed={collapsed} isActive={route === n.route} onClick={() => go(n.route)} />)}
        </nav>
        <main id="main-content" ref={mainRef} tabIndex={-1} className="main">
          <div className="column">
            {showUpdate(update.version, update.busy, store.connection === 'offline') ? (
              <div className="column__banner">
                <Banner tone={update.error ? 'error' : 'info'} title={`Oppwire ${update.version} is available.`}
                  action={<><Button size="sm" disabled={update.busy} onClick={update.install}>{update.busy ? 'Updating…' : 'Update and restart'}</Button><Button variant="ghost" size="sm" disabled={update.busy} onClick={update.later}>Later</Button></>}>{update.error}</Banner>
              </div>
            ) : banner ? (
              <div className="column__banner">
                <Banner tone={banner.tone} title={banner.title} action={'to' in banner && banner.to ? <Button size="sm" onClick={() => goAndFocus(banner.to)}>{banner.cta}</Button> : undefined}>{banner.body}</Banner>
              </div>
            ) : null}
            <div className="content">{screen}</div>
          </div>
          {panel ? (
            <div className={`detail-slot${wide ? '' : ' detail-slot--overlay'}`}>
              <DetailPanel ref={detailRef} key={selected.id} post={detailPost(selected, store.flags[selected.id])} isOverlay={!wide} onClose={sel.closeDetail}
                onOpen={() => void openOriginal(selected.url)} onSave={() => act.save(selected)} onDone={() => act.done(selected)} onDismiss={() => act.dismiss(selected)}
                onNotesChange={(notes) => store.setFlag(selected.id, { notes })}
                onToast={store.toast}
                onCorrect={(category) => { store.correct(selected.id, category); store.toast({ title: 'Category updated', tone: 'ok' }); }}
                onReclassify={() => { (store.mode === 'live' ? backend.reclassifyPost(selected.id) : Promise.resolve()).then(() => store.toast({ title: 'Reclassify queued', body: 'This post will be ranked again on the next batch.' })).catch((e: Error) => store.toast({ title: 'Could not reclassify', body: e.message, tone: 'error' })); }} />
            </div>
          ) : null}
        </main>
      </div>
      {paletteOpen ? <div className="ow-backdrop ow-backdrop--palette" onMouseDown={(e) => { if (e.target === e.currentTarget) setPaletteOpen(false); }}><CommandPalette groups={paletteGroups} onClose={() => setPaletteOpen(false)} /></div> : null}
      {shortcutsOpen ? <ShortcutsDialog onClose={() => setShortcutsOpen(false)} /> : null}
      {feedDialog ? (
        <CustomFeedDialog feed={feedDialog.feed} isNew={feedDialog.isNew}
          canMoveUp={store.customFeeds.findIndex((f) => f.id === feedDialog.feed.id) > 0}
          canMoveDown={store.customFeeds.findIndex((f) => f.id === feedDialog.feed.id) >= 0 && store.customFeeds.findIndex((f) => f.id === feedDialog.feed.id) < store.customFeeds.length - 1}
          onClose={() => setFeedDialog(null)} onSave={(feed) => saveFeed(feed, feedDialog.isNew)} onDelete={deleteFeed} onMove={moveFeed} />
      ) : null}
      <Toasts />
    </div>
  );
}

const SHORTCUT_SECTIONS: { section: string; rows: { keys: string[]; label: string }[] }[] = [
  { section: 'Posts', rows: [
    { keys: ['j', 'k'], label: 'Next / previous post' },
    { keys: ['Enter'], label: 'Open the post' },
    { keys: ['o'], label: 'Open the original' },
    { keys: ['s'], label: 'Save' },
    { keys: ['d'], label: 'Dismiss or restore' },
    { keys: ['e'], label: 'Mark done' },
  ]},
  { section: 'Navigate', rows: [
    { keys: ['g', 't'], label: 'Today' },
    { keys: ['g', 'f'], label: 'Feed' },
    { keys: ['g', 'c'], label: 'Calendar' },
    { keys: ['g', 's'], label: 'Saved' },
  ]},
  { section: 'General', rows: [
    { keys: ['⌘K'], label: 'Command palette' },
    { keys: ['⌘\\'], label: 'Toggle the sidebar' },
    { keys: ['?'], label: 'Keyboard shortcuts' },
    { keys: ['Esc'], label: 'Close' },
  ]},
];

function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  return (
    <Dialog title="Keyboard shortcuts" size="sm" description="Use Cmd on macOS and Ctrl on Windows and Linux. Single keys are inactive while typing in a field." onClose={onClose}>
      <div className="shortcuts">
        {SHORTCUT_SECTIONS.map((s) => (
          <div key={s.section} className="shortcuts__section">
            <div className="overline">{s.section}</div>
            {s.rows.map((r) => (
              <div key={r.label} className="shortcuts__row">
                <span className="shortcuts__label">{r.label}</span>
                <span className="shortcuts__keys">{r.keys.map((k) => <Kbd key={k}>{k}</Kbd>)}</span>
              </div>
            ))}
          </div>
        ))}
      </div>
    </Dialog>
  );
}

function Toasts() {
  const { toasts, dismissToast, setToastHovered, setToastFocused } = useStore();
  return (
    <div className="toasts" aria-label="Notifications">
      {toasts.map((t) => (
        <Toast key={t.id} tone={t.tone} title={t.title} onClose={() => dismissToast(t.id)}
          onMouseEnter={() => setToastHovered(t.id, true)}
          onMouseLeave={() => setToastHovered(t.id, false)}
          onFocus={() => setToastFocused(t.id, true)}
          onBlur={(e) => { if (shouldResumeOnBlur(e.currentTarget, e.relatedTarget)) setToastFocused(t.id, false); }}
          action={t.undo ? <Button variant="ghost" size="sm" onClick={() => { t.undo?.(); dismissToast(t.id); }}>Undo</Button> : undefined}>{t.body}</Toast>
      ))}
    </div>
  );
}
