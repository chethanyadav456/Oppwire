import { useEffect, useRef, useState } from 'react';
import * as backend from '../data/backend';
import { useStore } from '../data/store';
import type { CookieBrowser, MediaReader, MediaSettings as Settings, MediaView } from '../data/types';
import { Banner, RadioGroup, Select, Slider, StatusPill, Switch } from '../ui';

const BROWSERS = [
  { value: 'none', label: 'Off' }, { value: 'chrome', label: 'Chrome' }, { value: 'firefox', label: 'Firefox' },
  { value: 'safari', label: 'Safari' }, { value: 'edge', label: 'Edge' }, { value: 'brave', label: 'Brave' },
];

const MOCK: MediaView = {
  settings: { images: true, reader: 'tesseract', captions: true, speech: true, cookie_browser: 'none', max_ai_images_per_hour: 30, blocked_authors: [] },
  tools: { tesseract: true, yt_dlp: true, whisper: true }, ai_reading: false, last_error: null, last_video_error: null,
};

/** Changes save as they are made. `cloud` is whether the provider in use runs off this machine. */
export function MediaSettings({ isCloud: cloud }: { isCloud: boolean }) {
  const { mode, connection, toast } = useStore();
  const [view, setView] = useState<MediaView | null>(mode === 'live' ? null : MOCK);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);

  const loaded = useRef(false);

  // Loaded once the backend is online, and again when it comes back after a failed load.
  useEffect(() => {
    if (mode !== 'live' || connection !== 'online' || loaded.current) return;
    setError(null);
    backend.getMedia().then((v) => { loaded.current = true; setView(v); }).catch((e: Error) => setError(e.message));
  }, [mode, connection]);

  if (error) return <Banner tone="error" title="Could not load media settings.">{error}</Banner>;
  if (!view) return null;

  const { settings } = view;
  const set = (patch: Partial<Settings>) => {
    setView((v) => v && { ...v, settings: { ...v.settings, ...patch } });
    if (mode !== 'live') return;
    const mine = ++latest.current; // an earlier reply must not undo a later choice
    backend.updateMedia(patch)
      .then((v) => { if (mine === latest.current) setView(v); })
      .catch((e: Error) => toast({ title: 'Could not save', body: e.message, tone: 'error' }));
  };
  const usesAi = settings.reader !== 'tesseract';

  return (
    <section className="section" aria-label="Media reading">
      <h2 className="overline">Media reading</h2>
      <div className="panel panel--pad form">
        <Switch label="Read text in images" isChecked={settings.images} onChange={(images) => set({ images })} />
        {settings.images ? (
          <>
            <RadioGroup label="Image reader" value={settings.reader} onChange={(v) => set({ reader: v as MediaReader })} options={[
              { value: 'tesseract', label: 'Tesseract (on this machine)' },
              { value: 'ai', label: 'AI provider' },
              { value: 'tesseract_then_ai', label: 'Tesseract, then AI provider', hint: 'The provider is asked only when Tesseract finds little.' },
            ]} />
            {usesAi && view.ai_reading ? <p className="body-sm screen__sub">The model has to accept images.</p> : null}
            {usesAi && view.ai_reading ? (
              <Slider label="AI images per hour" min={0} max={100} value={settings.max_ai_images_per_hour} onChange={(v) => set({ max_ai_images_per_hour: v })} format={(v) => (v === 0 ? 'Unlimited' : `${v}`)} />
            ) : null}
            <div className="rowflex">
              <StatusPill status={view.tools.tesseract ? 'ok' : 'offline'}>{view.tools.tesseract ? 'Tesseract found' : 'Tesseract is not installed'}</StatusPill>
              {view.tools.tesseract ? null : <span className="screen__sub body-sm">On macOS: <span className="mono">brew install tesseract</span></span>}
            </div>
            {usesAi && !view.ai_reading ? <Banner tone="warn" title="This provider cannot read images.">Tesseract is used instead.</Banner> : null}
            {usesAi && view.ai_reading && cloud ? <Banner tone="info" icon="info">With cloud providers, images are sent to that provider.</Banner> : null}
            {view.last_error ? <Banner tone="warn" title="Last image problem.">{view.last_error}</Banner> : null}
          </>
        ) : null}
        <Switch label="Read YouTube captions" isChecked={settings.captions} onChange={(captions) => set({ captions })} />
        <Switch label="Transcribe speech in videos" isChecked={settings.speech} onChange={(speech) => set({ speech })} />
        {settings.speech ? <p className="body-sm screen__sub">Runs on this machine and can be slow. The speech model is downloaded the first time.</p> : null}
        {settings.captions || settings.speech ? (
          <>
            <div className="rowflex">
              <Select label="Browser cookies" options={BROWSERS} selected={[settings.cookie_browser]} onChange={([v]) => set({ cookie_browser: v as CookieBrowser })} />
              <StatusPill status={view.tools.yt_dlp ? 'ok' : 'offline'}>{view.tools.yt_dlp ? 'yt-dlp found' : 'yt-dlp is missing'}</StatusPill>
              <StatusPill status={view.tools.whisper ? 'ok' : 'offline'}>{view.tools.whisper ? 'faster-whisper found' : 'faster-whisper is missing'}</StatusPill>
            </div>
            {settings.cookie_browser === 'none' ? null : <Banner tone="warn" title="The platform may flag your account.">Your browser's login is used only to retry a video that needs it. Oppwire does not store the cookies.</Banner>}
            {view.last_video_error ? <Banner tone="warn" title="Last video problem.">{view.last_video_error}</Banner> : null}
          </>
        ) : null}
      </div>
    </section>
  );
}
