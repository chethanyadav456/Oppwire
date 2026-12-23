import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as backend from './backend';
import { DEFAULT_PREFS, MOCK_BROWSERS, MOCK_CUSTOM_FEEDS, MOCK_POSTS, MOCK_RULES, MOCK_SOURCES } from './fixtures';
import { relAgo } from '../lib/time';
import { applyRules, interestsFrom } from '../lib/rank';
import type { BoostRule, CustomFeed, PairedBrowser, Post, PostFlags, Preferences, SourceInfo } from './types';
import { getSetting, setSetting } from '../lib/settings';
import { feedbackSync, judgement, pastFeedback, type Outbox } from '../lib/feedbackSync';
import { ToastQueue } from '../lib/toastQueue';
import type { Category } from '../ui';
import { ALL_SOURCES } from '../lib/sources';

export interface ToastItem { id: number; title: string; body?: string; tone?: 'neutral' | 'ok' | 'warn' | 'error'; undo?: () => void }

interface Store {
  mode: 'live' | 'mock';
  connection: 'connecting' | 'online' | 'offline';
  retryIn: number;
  backendError: string | null;
  posts: Post[];
  postsLoading: boolean;
  flags: Record<string, PostFlags>;
  setFlag: (id: string, patch: PostFlags) => void;
  /** The user says this post belongs in another category. */
  correct: (id: string, category: Category) => void;
  devices: PairedBrowser[];
  refreshDevices: () => Promise<PairedBrowser[]>;
  removeDevice: (id: number | string) => Promise<void>;
  sources: SourceInfo[];
  /** Hides a source's posts in this app. The extension has its own per-site switch. */
  setSourceEnabled: (s: SourceInfo['source'], on: boolean) => void;
  customFeeds: CustomFeed[];
  saveCustomFeed: (feed: CustomFeed) => Promise<void>;
  deleteCustomFeed: (id: string) => Promise<void>;
  moveCustomFeed: (id: string, delta: -1 | 1) => Promise<void>;
  prefs: Preferences;
  setPrefs: (p: Preferences) => void;
  rules: BoostRule[];
  setRules: (r: BoostRule[]) => void;
  aiError: string | null;
  setAiError: (e: string | null) => void;
  toasts: ToastItem[];
  toast: (t: Omit<ToastItem, 'id'>) => void;
  dismissToast: (id: number) => void;
  setToastHovered: (id: number, hovered: boolean) => void;
  setToastFocused: (id: number, focused: boolean) => void;
}

const Ctx = createContext<Store | null>(null);
export const useStore = (): Store => {
  const s = useContext(Ctx);
  if (!s) throw new Error('useStore outside StoreProvider');
  return s;
};

const EMPTY_PREFS: Preferences = { keywords: [], topics: [], locations: [], roleTypes: [], blockedAuthors: [], blockedKeywords: [] };
const outbox = feedbackSync(
  { load: () => getSetting<Outbox>('feedbackOutbox', {/* empty */}), save: (o) => setSetting('feedbackOutbox', o) },
  backend.putFeedback,
);
const POLL_MS = 15_000;
// Preferences the classifier has not been sent yet. Stored, so an edit made offline still arrives after a restart.
const UNSYNCED = 'prefsUnsynced';
const llmPrefs = (p: Preferences) => ({ interests: interestsFrom(p), avoid: p.blockedKeywords.slice(0, 50) });

export function StoreProvider({ children }: { children: ReactNode }) {
  const mode: Store['mode'] = backend.inTauri() ? 'live' : 'mock';
  const [connection, setConnection] = useState<Store['connection']>(backend.inTauri() ? 'connecting' : 'online');
  const [retryIn, setRetryIn] = useState(POLL_MS / 1000);
  const nextTickAt = useRef(0);
  const [backendError, setBackendError] = useState<string | null>(null);
  const [livePosts, setLivePosts] = useState<Post[]>([]);
  const [postsLoading, setPostsLoading] = useState(mode === 'live');
  const [flags, setFlags] = useState<Record<string, PostFlags>>(() => getSetting('postFlags', {/* empty */}));
  const [liveDevices, setLiveDevices] = useState<PairedBrowser[]>([]);
  const [mockDevices, setMockDevices] = useState<PairedBrowser[]>(MOCK_BROWSERS);
  const [mockSources, setMockSources] = useState<SourceInfo[]>(MOCK_SOURCES);
  const [liveCustomFeeds, setLiveCustomFeeds] = useState<CustomFeed[]>([]);
  const [mockCustomFeeds, setMockCustomFeeds] = useState<CustomFeed[]>(MOCK_CUSTOM_FEEDS);
  const [hiddenSources, setHiddenSources] = useState<string[]>(() => getSetting('hiddenSources', []));
  // Sample prefs and rules only in mock mode: live mode must start empty, or invented keywords would be pushed to the classifier.
  const [prefs, setPrefsState] = useState<Preferences>(() => getSetting('prefs', mode === 'live' ? EMPTY_PREFS : DEFAULT_PREFS));
  const [rules, setRulesState] = useState<BoostRule[]>(() => getSetting('rules', mode === 'live' ? [] : MOCK_RULES));
  const prefsSaved = useRef(getSetting<Preferences | null>('prefs', null) !== null);
  // A device with no saved preferences takes the backend's before it writes anything back.
  const adopt = useRef(!prefsSaved.current);
  const blocked = useRef(prefs.blockedAuthors);
  blocked.current = prefs.blockedAuthors;
  const latestPrefs = useRef(prefs);
  latestPrefs.current = prefs;
  const prefsVersion = useRef(0);
  const llmQueue = useRef<Promise<void>>(Promise.resolve());
  const [aiError, setAiError] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const seq = useRef(0);
  const toastQueue = useRef<ToastQueue<ToastItem> | null>(null);
  if (toastQueue.current === null) toastQueue.current = new ToastQueue<ToastItem>({ onChange: setToasts });
  useEffect(() => () => { toastQueue.current?.dispose(); }, []);
  const live = mode === 'live';

  // One getLlm -> putLlm at a time, each sending the newest preferences, so an older request never overwrites a newer edit.
  const pushPrefs = useCallback(() => {
    llmQueue.current = llmQueue.current.then(async () => {
      const version = prefsVersion.current;
      try {
        const v = await backend.getLlm();
        await backend.putLlm({ ...v.settings, prefs: llmPrefs(latestPrefs.current) });
        if (version === prefsVersion.current) setSetting(UNSYNCED, false);
      } catch { /* still unsynced: the next poll that finds the backend online sends it */ }
    });
  }, []);

  // ---- connection + polling (live mode only) ----
  const refreshDevices = useCallback(async () => {
    if (!live) return mockDevices;
    const d = await backend.fetchDevices();
    setLiveDevices(d);
    return d;
  }, [live, mockDevices]);

  useEffect(() => {
    if (!live) { setConnection('online'); setPostsLoading(false); return; }
    let stop = false;
    const stopRef = { current: () => {/* empty */} };
    (async () => {
      try { await backend.connect(); } catch (e) { if (!stop) { setBackendError(String((e as Error).message ?? e)); setConnection('offline'); setRetryIn(0); setPostsLoading(false); } return; }
      if (!getSetting('feedbackBackfilled', false)) {
        for (const [id, patch] of pastFeedback(getSetting<Record<string, PostFlags>>('postFlags', {/* empty */}))) outbox.add(id, patch);
        setSetting('feedbackBackfilled', true);
      }
      const tick = async () => {
        if (stop) return;
        if (!(await backend.health())) { if (!stop) { setConnection('offline'); setPostsLoading(false); } return; }
        try {
          await outbox.flush(); // first, so the posts fetched next already reflect it
          const [p, d, llm, media, custom] = await Promise.all([backend.fetchPosts(), backend.fetchDevices(), backend.getLlm(), backend.getMedia(), backend.getCustomFeeds()]);
          if (stop) return;
          setLivePosts(p); setLiveDevices(d); setLiveCustomFeeds(custom); setAiError(llm.worker.last_error);
          if (adopt.current) {
            // Show what the backend already knows instead of blanks, keeping anything typed before it answered.
            const edited = prefsSaved.current;
            adopt.current = false; prefsSaved.current = true;
            setPrefsState((cur) => {
              const next = { ...cur, ...(edited ? {/* empty */} : { keywords: llm.settings.prefs.interests, blockedKeywords: llm.settings.prefs.avoid }), blockedAuthors: [...new Set([...cur.blockedAuthors, ...media.settings.blocked_authors])] };
              setSetting('prefs', next);
              return next;
            });
          } else {
            // Every poll, so an edit made while offline still arrives. Unchanged lists are not written.
            backend.syncBlockedAuthors(blocked.current).catch(() => {/* empty */});
          }
          if (getSetting(UNSYNCED, false)) pushPrefs(); // edited while connecting or offline
          setConnection('online'); setBackendError(null);
        } catch (e) { if (!stop) { setConnection('offline'); setBackendError(String((e as Error).message)); } }
        setPostsLoading(false);
      };
      let timer: ReturnType<typeof setTimeout> | undefined;
      // A timeout chain rather than an interval, so the offline countdown knows exactly when the next try is.
      const loop = async () => {
        await tick();
        if (stop) return;
        nextTickAt.current = Date.now() + POLL_MS;
        timer = setTimeout(loop, POLL_MS);
      };
      stopRef.current = () => clearTimeout(timer);
      await loop();
    })();
    return () => { stop = true; stopRef.current(); };
  }, [live, pushPrefs]);

  // The countdown only runs while offline: online, nothing needs to re-render every second.
  useEffect(() => {
    if (!live || connection !== 'offline') return;
    // nextTickAt stays 0 when the backend could not start at all: there is no retry to count down to.
    const update = () => { if (nextTickAt.current) setRetryIn(Math.max(1, Math.ceil((nextTickAt.current - Date.now()) / 1000))); };
    update();
    const cd = setInterval(update, 1000);
    return () => clearInterval(cd);
  }, [live, connection]);

  // ---- local user state ----
  const setFlag = useCallback((id: string, patch: PostFlags) => {
    setFlags((f) => { const next = { ...f, [id]: { ...f[id], ...patch } }; setSetting('postFlags', next); return next; });
    const said = judgement(patch);
    if (live && Object.keys(said).length) { outbox.add(id, said); void outbox.flush(); }
  }, [live]);
  const correct = useCallback((id: string, category: Category) => {
    if (!live) return;
    // Shown at once; priority follows when the backend answers.
    setLivePosts((ps) => ps.map((p) => (p.id === id
      ? { ...p, category, deadlineVerb: category === 'event' ? 'Starts' : 'Closes', classifier: p.classifier && { ...p.classifier, corrected: true } }
      : p)));
    outbox.add(id, { category });
    void outbox.flush().then(backend.fetchPosts).then(setLivePosts).catch(() => {/* empty */}); // offline: the next poll sends it
  }, [live]);
  const setPrefs = useCallback((p: Preferences) => {
    setPrefsState(p); setSetting('prefs', p); prefsSaved.current = true;
    latestPrefs.current = p;
    if (!live) return;
    // Keywords, topics, locations and roles are all interests to the classifier; blocked keywords are what to avoid.
    prefsVersion.current++;
    setSetting(UNSYNCED, true);
    if (connection === 'online' && !adopt.current) {
      pushPrefs();
      backend.syncBlockedAuthors(p.blockedAuthors).catch(() => {/* empty */});
    }
  }, [live, connection, pushPrefs]);
  const setRules = useCallback((r: BoostRule[]) => { setRulesState(r); setSetting('rules', r); }, []);
  const setSourceEnabled = useCallback((s: SourceInfo['source'], on: boolean) => {
    if (!live) { setMockSources((xs) => xs.map((x) => (x.source === s ? { ...x, enabled: on } : x))); return; }
    setHiddenSources((h) => { const next = on ? h.filter((x) => x !== s) : [...h, s]; setSetting('hiddenSources', next); return next; });
  }, [live]);

  const removeDevice = useCallback(async (id: number | string) => {
    if (live) { await backend.revokeDevice(id); await refreshDevices(); } else setMockDevices((d) => d.filter((x) => x.id !== id));
  }, [live, refreshDevices]);

  const customFeeds = live ? liveCustomFeeds : mockCustomFeeds;
  const writeCustomFeeds = useCallback(async (next: CustomFeed[]) => {
    const before = live ? liveCustomFeeds : mockCustomFeeds;
    if (live) setLiveCustomFeeds(next); else setMockCustomFeeds(next);
    if (!live) return;
    try {
      setLiveCustomFeeds(await backend.putCustomFeeds(next));
    } catch (e) {
      setLiveCustomFeeds(before);
      throw e;
    }
  }, [live, liveCustomFeeds, mockCustomFeeds]);
  const saveCustomFeed = useCallback(async (feed: CustomFeed) => {
    const exists = customFeeds.some((f) => f.id === feed.id);
    const next = exists ? customFeeds.map((f) => (f.id === feed.id ? feed : f)) : [...customFeeds, feed];
    await writeCustomFeeds(next);
  }, [customFeeds, writeCustomFeeds]);
  const deleteCustomFeed = useCallback(async (id: string) => {
    await writeCustomFeeds(customFeeds.filter((f) => f.id !== id));
  }, [customFeeds, writeCustomFeeds]);
  const moveCustomFeed = useCallback(async (id: string, delta: -1 | 1) => {
    const index = customFeeds.findIndex((f) => f.id === id);
    const target = index + delta;
    if (index < 0 || target < 0 || target >= customFeeds.length) return;
    const next = [...customFeeds];
    [next[index], next[target]] = [next[target], next[index]];
    await writeCustomFeeds(next);
  }, [customFeeds, writeCustomFeeds]);

  const dismissToast = useCallback((id: number) => { toastQueue.current?.dismiss(id); }, []);
  const setToastHovered = useCallback((id: number, hovered: boolean) => { toastQueue.current?.setHovered(id, hovered); }, []);
  const setToastFocused = useCallback((id: number, focused: boolean) => { toastQueue.current?.setFocused(id, focused); }, []);
  const toast = useCallback((t: Omit<ToastItem, 'id'>) => {
    const id = ++seq.current;
    toastQueue.current?.push({ ...t, id });
  }, []);

  // Sample posts already include their boosts.
  const posts = useMemo(() => (live ? livePosts.map((p) => applyRules(p, rules)) : MOCK_POSTS), [live, livePosts, rules]);
  const devices = live ? liveDevices : mockDevices;
  const sources = useMemo<SourceInfo[]>(() => {
    if (!live) return mockSources;
    // Derived from stored posts. The backend does not track extractor health, so every source reads ok.
    return ALL_SOURCES.map((source) => {
      const mine = livePosts.filter((p) => p.source === source);
      const latest = mine.reduce((m, p) => Math.max(m, Date.parse(p.seenAt)), 0);
      return { source, enabled: !hiddenSources.includes(source), lastSynced: latest ? `${relAgo(new Date(latest).toISOString())} ago` : 'never', postsToday: mine.filter((p) => Date.now() - Date.parse(p.seenAt) < 86_400_000).length, health: 'ok' as const };
    });
  }, [live, mockSources, livePosts, hiddenSources]);
  // Memoized, so consumers only re-render when something they can read has changed.
  const value = useMemo<Store>(() => ({
    mode, connection, retryIn, backendError, posts, postsLoading, flags, setFlag, correct,
    devices, refreshDevices, removeDevice, sources, setSourceEnabled, customFeeds, saveCustomFeed, deleteCustomFeed, moveCustomFeed,
    prefs, setPrefs, rules, setRules, aiError, setAiError, toasts, toast, dismissToast, setToastHovered, setToastFocused,
  }), [mode, connection, retryIn, backendError, posts, postsLoading, flags, setFlag, correct,
    devices, refreshDevices, removeDevice, sources, setSourceEnabled, customFeeds, saveCustomFeed, deleteCustomFeed, moveCustomFeed,
    prefs, setPrefs, rules, setRules, aiError, toasts, toast, dismissToast, setToastHovered, setToastFocused]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
