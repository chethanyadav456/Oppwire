import { useCallback, useEffect, useRef, useState } from 'react';
import * as backend from '../data/backend';
import { useStore } from '../data/store';
import type { LumaPlace, OpportunitySettings, OpportunityView } from '../data/types';
import { OPPORTUNITY_SOURCES } from '../lib/sources';
import { relAgo } from '../lib/time';
import { Banner, Button, Select, SourceRow, StatusPill, Switch } from '../ui';

type OpportunitySource = 'devfolio' | 'unstop' | 'luma';
const SOURCE_ORDER = OPPORTUNITY_SOURCES as OpportunitySource[];
const INTERVALS = [1, 3, 6, 12, 24].map((h) => ({ value: String(h), label: `Every ${h} hour${h === 1 ? '' : 's'}` }));
const copySettings = (s: OpportunitySettings): OpportunitySettings => JSON.parse(JSON.stringify(s)) as OpportunitySettings;
const status = () => ({ running: false, last_started_at: null, last_finished_at: null, last_error: null, seen: 0, accepted: 0, updated: 0, pages: 0, truncated: false, duration_ms: 0 });

function mockView(): OpportunityView {
  return {
    settings: { enabled: true, interval_hours: 6, devfolio: { enabled: true }, unstop: { enabled: true }, luma: { enabled: true, local: true, places: [] } },
    worker: { running: false, next_run_at: new Date(Date.now() + 5 * 3_600_000).toISOString(), sources: { devfolio: status(), unstop: status(), luma: status() } },
  };
}

const MOCK_PLACES: LumaPlace[] = [
  { slug: 'hyderabad', name: 'Hyderabad', api_id: 'p1', event_count: 41, timezone: 'Asia/Kolkata', latitude: 17.385, longitude: 78.4867 },
  { slug: 'bengaluru', name: 'Bengaluru', api_id: 'p2', event_count: 63, timezone: 'Asia/Kolkata', latitude: 12.9716, longitude: 77.5946 },
  { slug: 'london', name: 'London', api_id: 'p3', event_count: 55, timezone: 'Europe/London', latitude: 51.5072, longitude: -0.1276 },
];


export function OpportunitySources() {
  const { mode, toast, setSourceEnabled, posts } = useStore();
  const live = mode === 'live';
  const [view, setView] = useState<OpportunityView | null>(() => (live ? null : mockView()));
  const [places, setPlaces] = useState<LumaPlace[]>(() => (live ? [] : MOCK_PLACES));
  const [placesError, setPlacesError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState<string | null>(null);
  const settingsRef = useRef<OpportunitySettings | null>(live ? null : mockView().settings);
  const queue = useRef<Promise<void>>(Promise.resolve());

  const load = useCallback(async (silent = false) => {
    if (!live) return;
    try {
      const next = await backend.getOpportunities();
      settingsRef.current = next.settings;
      setView(next);
    } catch (e) {
      if (!silent) toast({ title: 'Could not load opportunity settings', body: (e as Error).message, tone: 'error' });
    }
  }, [live, toast]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!live) return;
    const ms = view?.worker.running || SOURCE_ORDER.some((s) => view?.worker.sources[s].running) ? 3000 : 10_000;
    const timer = setInterval(() => void load(true), ms);
    return () => clearInterval(timer);
  }, [live, load, view?.worker]);

  const loadPlaces = useCallback(async () => {
    if (!live) return;
    try {
      setPlacesError(null);
      setPlaces((await backend.getLumaPlaces()).places);
    } catch (e) {
      setPlacesError((e as Error).message);
    }
  }, [live]);
  useEffect(() => {
    if (!live || !view?.settings.enabled || !view.settings.luma.enabled) return;
    void loadPlaces();
  }, [live, loadPlaces, view?.settings.enabled, view?.settings.luma.enabled]);

  const updateSettings = useCallback((change: (settings: OpportunitySettings) => void) => {
    const base = settingsRef.current;
    if (!base) return;
    const next = copySettings(base);
    change(next);
    settingsRef.current = next;
    setView((cur) => (cur ? { ...cur, settings: next } : cur));
    if (!live) return;
    queue.current = queue.current.then(async () => {
      const toSend = settingsRef.current;
      if (!toSend) return;
      try {
        const saved = await backend.putOpportunities(copySettings(toSend));
        setView((cur) => (cur ? { ...cur, settings: settingsRef.current === toSend ? saved.settings : cur.settings, worker: saved.worker } : cur));
        if (settingsRef.current === toSend) settingsRef.current = saved.settings;
      } catch (e) {
        toast({ title: 'Could not save opportunity settings', body: (e as Error).message, tone: 'error' });
        await load(true);
      }
    });
  }, [live, load, toast]);

  const refresh = useCallback(async (source?: OpportunitySource) => {
    if (!live) { toast({ title: 'Sample data does not collect listings' }); return; }
    const key = source ?? 'all';
    setSyncing(key);
    try {
      const result = await backend.syncOpportunities(source);
      toast(result.started
        ? { title: source ? 'Source sync started' : 'Opportunity sync started', body: 'Results appear as the collector finishes.', tone: 'ok' }
        : { title: 'A sync is already running', tone: 'warn' });
      await new Promise((resolve) => setTimeout(resolve, 500));
      await load(true);
    } catch (e) {
      toast({ title: 'Could not start sync', body: (e as Error).message, tone: 'error' });
    } finally {
      setSyncing(null);
    }
  }, [live, load, toast]);

  if (!view) {
    return <section className="section" aria-label="Opportunity sites"><h2 className="overline">Opportunity sites</h2><div className="panel panel--pad"><p className="body-sm">Loading collection settings.</p></div></section>;
  }

  const settings = view.settings;
  const worker = view.worker;
  const errors = SOURCE_ORDER.map((s) => [s, worker.sources[s].last_error] as const).filter(([, e]) => e);
  const nextRun = worker.next_run_at ? new Date(worker.next_run_at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : 'Not scheduled';
  const postsToday = (source: OpportunitySource) => posts.filter((p) => p.source === source && Date.now() - Date.parse(p.seenAt) < 86_400_000).length;
  const placeOptions = [...places];
  for (const slug of settings.luma.places) {
    if (!placeOptions.some((p) => p.slug === slug)) placeOptions.push({ slug, name: slug, api_id: null, event_count: null, timezone: null, latitude: null, longitude: null });
  }

  return (
    <section className="section" aria-label="Opportunity sites">
      <div className="section__head">
        <h2 className="overline">Opportunity sites</h2>
        <StatusPill status={worker.running ? 'syncing' : settings.enabled ? 'ok' : 'idle'}>{worker.running ? 'Syncing' : settings.enabled ? 'Scheduled' : 'Off'}</StatusPill>
        <span className="spacer" />
        <Button size="sm" icon="refresh-cw" disabled={!live || !settings.enabled || worker.running || syncing === 'all'} onClick={() => void refresh()}>
          {syncing === 'all' ? 'Starting…' : 'Sync now'}
        </Button>
      </div>

      <div className="panel panel--pad form">
        <Switch label="Collect jobs, internships, hackathons, competitions, workshops and quizzes" isChecked={settings.enabled}
          onChange={(enabled) => updateSettings((s) => { s.enabled = enabled; })} />
        <Select label="Collection interval" selected={[String(settings.interval_hours)]} onChange={(v) => updateSettings((s) => { s.interval_hours = Number(v[0]); })} options={INTERVALS} />
        <div className="rowflex"><span className="body-strong">Next collection</span><span className="mono">{settings.enabled ? nextRun : 'Off'}</span></div>
        <p className="body-sm screen__sub">The first Unstop scan is a full scan and can take several minutes. Later scans are incremental, with a full refresh once a day to catch edits.</p>
      </div>

      <div className="panel">
        {SOURCE_ORDER.map((source) => {
          const st = worker.sources[source];
          const enabled = settings[source].enabled;
          const health = st.last_error ? 'broken' : st.truncated ? 'degraded' : 'ok';
          const healthLabel = st.running ? 'Syncing' : st.last_error ? 'Error' : st.truncated ? 'Capped' : undefined;
          return (
            <SourceRow key={source} source={source} isEnabled={enabled}
              lastSynced={st.running ? 'now' : st.last_finished_at ? `${relAgo(st.last_finished_at)} ago` : 'never'}
              postsToday={postsToday(source)} health={health} healthLabel={healthLabel}
              action={<Button variant="ghost" size="sm" icon="refresh-cw" aria-label={`Sync ${source}`}
                disabled={!live || !settings.enabled || !enabled || st.running || syncing === source} onClick={() => void refresh(source)}>Sync</Button>}
              onToggle={(on) => {
                setSourceEnabled(source, on);
                updateSettings((s) => { s[source].enabled = on; });
              }} />
          );
        })}
      </div>
      <p className="body-sm screen__sub">Turning a site off stops collection and hides its existing posts here. Public pages are read without accounts or cookies.</p>

      {errors.map(([source, error]) => <Banner key={source} tone="error" title={`${source[0].toUpperCase() + source.slice(1)} collection failed.`}>{error}</Banner>)}

      <div className="panel panel--pad form">
        <div className="section__head"><h3 className="body-strong">Luma discovery</h3></div>
        <Switch label="Include events near this network location" isChecked={settings.luma.local} onChange={(local) => updateSettings((s) => { s.luma.local = local; })} />
        <Select label="Curated places" icon="map-pin" isMultiple selected={settings.luma.places}
          onChange={(selected) => updateSettings((s) => { s.luma.places = selected; })}
          options={placeOptions.map((p) => ({ value: p.slug, label: p.name, meta: p.event_count == null ? undefined : `${p.event_count} events` }))} />
        {placesError ? (
          <div className="rowflex">
            <span className="body-sm screen__sub">Could not load the Luma place list: {placesError}</span>
            <Button variant="ghost" size="sm" onClick={() => void loadPlaces()}>Retry</Button>
          </div>
        ) : null}
        <p className="body-sm screen__sub">Luma discovery is geographic. Local uses the public location inferred from this machine's network; curated places add the cities you choose. Up to 200 events per area are collected each run.</p>
      </div>
    </section>
  );
}
