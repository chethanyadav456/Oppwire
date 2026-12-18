import { useEffect, useRef, useState } from 'react';
import * as backend from '../data/backend';
import { PROVIDERS } from '../data/fixtures';
import { useStore } from '../data/store';
import { MediaSettings } from './MediaSettings';
import type { LearningView, LlmSettings, LlmTestResult, LlmView, ProviderId } from '../data/types';
import { Banner, Button, ProviderCard, Slider, StatusPill, TextField } from '../ui';
import { handleRadioGroupKeyDown } from '../ui/cx';

const MOCK: LlmView = {
  settings: { provider: 'off', model: '', base_url: '', batch_size: 30, priority_threshold: 3, confidence_threshold: 0.6, max_batches_per_hour: 20, timeout_seconds: 120, prefs: { interests: [], avoid: [] } },
  has_key: { anthropic: false, openai_compat: false, gemini: false, openrouter: false },
  worker: { last_run_at: null, last_error: null, classified_total: 0, batches_last_hour: 0, paused_for_seconds: 0 },
};
// Mock mode has no backend to test against, so it walks through the three failure shapes the UI has to show.
const MOCK_TESTS: LlmTestResult[] = [
  { health: { provider: 'x', ok: true, message: 'ok' }, test: { ran: true, ok: true, latency_ms: 842 } },
  { health: { provider: 'x', ok: false, message: 'Not logged in' }, test: { ran: false } },
  { health: { provider: 'x', ok: false, message: 'Model not found' }, test: { ran: false } },
];

const MOCK_LEARNING: LearningView = { model: 'ready', corrections: 0, kept: 0, dismissed: 0 };
const MODEL_STATE: Record<LearningView['model'], string> = {
  ready: 'The local model is ready.',
  downloading: 'Downloading the local model (about 120 MB). Keyword rules are used until then.',
  unavailable: 'The local model could not be loaded. Keyword rules are used, and it is tried again at the next start.',
};

type Outcome = { tone: 'ok' | 'warn' | 'error'; title: string; body: string };

function outcome(r: LlmTestResult): Outcome {
  const msg = r.health.message ?? '';
  if (r.health.ok && r.test.ran && r.test.ok) return { tone: 'ok', title: 'Connection works', body: `Classified two sample posts in ${r.test.latency_ms ?? 0} ms.` };
  if (r.health.ok && r.test.ran) return { tone: 'error', title: 'Test failed', body: r.test.error ?? 'The provider returned no results.' };
  if (r.health.ok) return { tone: 'ok', title: 'Nothing to test', body: 'Classification is off, so posts use the in-house classifier.' };
  if (/log(ged)?[ -]?in/i.test(msg)) return { tone: 'warn', title: 'Not logged in', body: 'Run `claude login` on this machine, then test again.' };
  if (/model/i.test(msg)) return { tone: 'warn', title: 'Model missing', body: `${msg}. Check the model name or pull it first.` };
  return { tone: 'error', title: 'Could not connect', body: msg || 'The provider did not respond.' };
}

export function AiSettings() {
  const { mode, connection, toast, setAiError } = useStore();
  const [view, setView] = useState<LlmView | null>(mode === 'live' ? null : MOCK);
  const [draft, setDraft] = useState<LlmSettings | null>(mode === 'live' ? null : MOCK.settings);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Outcome | null>(null);
  const mockTest = useRef(0);
  const [learning, setLearning] = useState<LearningView | null>(mode === 'live' ? null : MOCK_LEARNING);
  const keyFormRef = useRef<HTMLFormElement>(null);

  const loaded = useRef(false);

  // Loaded once the backend is online, and again when it comes back after a failed load. A loaded draft is never replaced.
  useEffect(() => {
    if (mode !== 'live' || connection !== 'online' || loaded.current) return;
    setError(null);
    backend.getLlm().then((v) => { loaded.current = true; setView(v); setDraft(v.settings); }).catch((e: Error) => setError(e.message));
    backend.getLearning().then(setLearning).catch(() => {/* empty */}); // the section is left out
  }, [mode, connection]);

  if (error) return <div className="screen"><Banner tone="error" title="Could not load AI settings.">{error}</Banner></div>;
  if (!view || !draft) return <div className="screen"><h1 className="title-lg">AI Settings</h1></div>;

  const provider = PROVIDERS.find((p) => p.id === draft.provider) ?? PROVIDERS[0];
  const set = <K extends keyof LlmSettings>(k: K, v: LlmSettings[K]) => { setDraft({ ...draft, [k]: v }); setResult(null); };
  const choose = (id: ProviderId) => {
    const p = PROVIDERS.find((x) => x.id === id)!;
    setDraft({ ...draft, provider: id, model: p.defaultModel, base_url: p.defaultBaseUrl });
    setResult(null);
  };
  const hasKey = !!view.has_key[provider.id];

  const save = async () => {
    setBusy(true);
    try {
      if (mode === 'live') { const v = await backend.putLlm(draft); setView(v); setDraft(v.settings); setAiError(v.worker.last_error); }
      else setView({ ...view, settings: draft });
      toast({ title: 'AI settings saved', tone: 'ok' });
    } catch (e) { toast({ title: 'Could not save', body: (e as Error).message, tone: 'error' }); }
    setBusy(false);
  };

  const saveKey = async (form: HTMLFormElement) => {
    // The key is read straight from the form field and sent to the backend. It is never held in React state.
    const field = form.elements.namedItem('api_key') as HTMLInputElement;
    const key = field.value.trim();
    if (!key) return;
    try {
      if (mode === 'live') await backend.putSecret(provider.id, key);
      field.value = '';
      setView({ ...view, has_key: { ...view.has_key, [provider.id]: true } });
      toast({ title: 'Key stored', body: 'Saved in the OS keychain.', tone: 'ok' });
    } catch (e) { toast({ title: 'Could not store key', body: (e as Error).message, tone: 'error' }); }
  };

  const removeKey = async () => {
    try {
      if (mode === 'live') await backend.deleteSecret(provider.id);
      setView({ ...view, has_key: { ...view.has_key, [provider.id]: false } });
      toast({ title: 'Key removed' });
      requestAnimationFrame(() => (keyFormRef.current?.elements.namedItem('api_key') as HTMLInputElement | null)?.focus());
    } catch (e) { toast({ title: 'Could not remove key', body: (e as Error).message, tone: 'error' }); }
  };

  const test = async () => {
    setBusy(true); setResult(null);
    try { setResult(outcome(mode === 'live' ? await backend.testLlm() : MOCK_TESTS[mockTest.current++ % MOCK_TESTS.length])); }
    catch (e) { setResult({ tone: 'error', title: 'Could not connect', body: (e as Error).message }); }
    setBusy(false);
  };

  const saved = view.settings.provider;
  return (
    <div className="screen">
      <div className="screen__head"><h1 className="title-lg">AI Settings</h1><span className="screen__sub body-sm">Optional. Without a provider, posts use the in-house classifier.</span></div>

      {learning ? (
        <section className="section" aria-label="In-house classifier">
          <h2 className="overline">In-house classifier</h2>
          <div className="panel panel--pad stack stack--md">
            <p className="body-sm">{`Learned from ${learning.corrections} ${learning.corrections === 1 ? 'correction' : 'corrections'}, ${learning.kept} kept and ${learning.dismissed} dismissed. Ordering starts learning after 5 kept and 5 dismissed.`}</p>
            <p className="body-sm screen__sub">{MODEL_STATE[learning.model]}</p>
          </div>
        </section>
      ) : null}

      <section className="section" aria-label="Provider">
        <h2 className="overline">Provider</h2>
        <div className="providers" role="radiogroup" aria-label="AI provider" onKeyDown={handleRadioGroupKeyDown}>
          {PROVIDERS.map((p) => (
            <ProviderCard key={p.id} name={p.name} description={p.description} icon={p.icon} isSelected={draft.provider === p.id} tabIndex={draft.provider === p.id ? 0 : -1} onSelect={() => choose(p.id)}
              meta={saved === p.id ? 'In use' : undefined} status={saved === p.id && p.id !== 'off' ? (view.worker.last_error ? 'broken' : 'ok') : undefined} statusLabel={saved === p.id && view.worker.last_error ? 'Error' : undefined} />
          ))}
        </div>
        {provider.cloud ? <Banner tone="info" icon="info">With cloud providers, post text is sent to that provider.</Banner> : null}
      </section>

      {provider.id !== 'off' ? (
        <section className="section" aria-label={`${provider.name} settings`}>
          <h2 className="overline">{provider.name}</h2>
          <div className="panel panel--pad form">
            <div className="form__grid">
              <TextField label="Model" isMono value={draft.model} placeholder={provider.defaultModel || 'Model name'} onChange={(e) => set('model', e.target.value)} />
              {!['claude_cli', 'gemini', 'openrouter'].includes(provider.id) ? <TextField label="Base URL" isMono value={draft.base_url} placeholder={provider.defaultBaseUrl || 'https://'} onChange={(e) => set('base_url', e.target.value)} /> : null}
            </div>
            {provider.keyed ? (
              <form ref={keyFormRef} className="stack--md stack" onSubmit={(e) => { e.preventDefault(); void saveKey(e.currentTarget); }}>
                <TextField label="API key" isMasked name="api_key" autoComplete="off" placeholder={hasKey ? 'Key stored. Paste a new one to replace it.' : 'Paste your key'} hint="Stored in OS keychain"
                  trailing={hasKey ? <StatusPill status="ok">Stored</StatusPill> : undefined} />
                <div className="rowflex"><Button type="submit" size="sm">Store key</Button>{hasKey ? <Button variant="ghost" size="sm" onClick={() => void removeKey()}>Remove key</Button> : null}</div>
              </form>
            ) : null}
            <div className="form__grid">
              <Slider label="Priority threshold" min={1} max={5} value={draft.priority_threshold} onChange={(v) => set('priority_threshold', v)} format={(v) => `P${v}`} hint="Only posts at or above this priority are sent to the provider." />
              <Slider label="Confidence threshold" min={0} max={100} step={5} value={Math.round(draft.confidence_threshold * 100)} onChange={(v) => set('confidence_threshold', v / 100)} format={(v) => `${v}%`} hint="Results below this are kept as in-house calls." />
              <Slider label="Batch size" min={1} max={100} value={draft.batch_size} onChange={(v) => set('batch_size', v)} format={(v) => `${v} posts`} hint="Posts per request." />
              <Slider label="Rate limit" min={0} max={100} value={draft.max_batches_per_hour} onChange={(v) => set('max_batches_per_hour', v)} format={(v) => (v === 0 ? 'Unlimited' : `${v} per hour`)} hint="Requests per hour. 0 means no limit." />
            </div>
          </div>
        </section>
      ) : null}

      <div className="rowflex">
        <Button variant="primary" onClick={() => void save()} disabled={busy}>Save settings</Button>
        <Button icon="plug" onClick={() => void test()} disabled={busy}>Test connection</Button>
      </div>
      {result ? <Banner tone={result.tone} title={`${result.title}.`}>{result.body}</Banner> : null}

      {/* Keyed by the saved provider: what can read images changes with it. */}
      <MediaSettings key={saved} isCloud={!!PROVIDERS.find((p) => p.id === saved)?.cloud} />
    </div>
  );
}
