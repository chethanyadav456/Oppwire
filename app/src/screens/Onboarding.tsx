import { useEffect, useRef, useState } from 'react';
import { PAIR_STEPS, PAIR_TOTAL, usePairingCode } from '../app/usePairingCode';
import * as backend from '../data/backend';
import { PROVIDERS } from '../data/fixtures';
import { useStore } from '../data/store';
import type { ProviderId } from '../data/types';
import wordmark from '../assets/oppwire-horizontal-on-dark.svg';
import wordmarkLight from '../assets/oppwire-horizontal.svg';
import { copyText } from '../lib/clipboard';
import { useTheme } from '../lib/theme';
import { ExtensionInstall } from './ExtensionInstall';
import { Banner, Button, ChipInput, PairingCode, ProviderCard, Stepper } from '../ui';
import { handleRadioGroupKeyDown } from '../ui/cx';

const STEPS = ['Welcome', 'Install & pair', 'Pick interests', 'AI provider'];

export function Onboarding({ onDone }: { onDone: () => void }) {
  const { prefs, setPrefs, mode, toast } = useStore();
  const { theme } = useTheme();
  const [step, setStep] = useState(0);
  const [provider, setProvider] = useState<ProviderId>('off');
  const headingRef = useRef<HTMLHeadingElement>(null);
  const firstStep = useRef(true);

  useEffect(() => {
    if (firstStep.current) { firstStep.current = false; return; }
    headingRef.current?.focus();
  }, [step]);

  const { code, secondsLeft, error: pairError, regenerate } = usePairingCode(step === 1);

  const finish = async () => {
    if (provider !== 'off' && mode === 'live') {
      try { const v = await backend.getLlm(); const p = PROVIDERS.find((x) => x.id === provider)!; await backend.putLlm({ ...v.settings, provider, model: p.defaultModel, base_url: p.defaultBaseUrl }); } catch { /* finish anyway; AI Settings shows the state */ }
    }
    onDone();
  };
  const next = () => (step < STEPS.length - 1 ? setStep(step + 1) : void finish());
  const cloud = PROVIDERS.find((p) => p.id === provider)?.cloud;

  return (
    <div className="onboarding">
      <div className="onboarding__card">
        <Stepper steps={STEPS} current={step} />
        {step === 0 ? (
          <div className="onboarding__hero">
            <img src={theme === 'dark' ? wordmark : wordmarkLight} alt="Oppwire" />
            <h1 ref={headingRef} tabIndex={-1} className="display">A calm inbox for opportunities</h1>
            <p className="body screen__sub">Oppwire collects posts from LinkedIn, X, Instagram and YouTube through a browser extension, then sorts them so deadlines and new ideas surface without a feed. Everything stays on this machine.</p>
          </div>
        ) : null}
        {step === 1 ? (
          <div className="stack">
            <h1 ref={headingRef} tabIndex={-1} className="title-lg">Install the extension and pair it</h1>
            <ExtensionInstall />
            {pairError ? (
              <div className="stack">
                <p className="body-sm" role="alert">{pairError}</p>
                <div><Button variant="ghost" size="sm" onClick={() => void regenerate()}>Try again</Button></div>
              </div>
            ) : (
              <PairingCode code={code} secondsLeft={secondsLeft} totalSeconds={PAIR_TOTAL} steps={PAIR_STEPS}
                onCopy={() => void copyText(code, toast, { copied: 'Code copied', failed: 'Could not copy code' })} onRegenerate={() => void regenerate()} />
            )}
          </div>
        ) : null}
        {step === 2 ? (
          <div className="stack">
            <h1 ref={headingRef} tabIndex={-1} className="title-lg">What should Oppwire look for?</h1>
            <ChipInput label="Keywords" placeholder="Add a keyword" value={prefs.keywords} onChange={(v) => setPrefs({ ...prefs, keywords: v })} hint="Press Enter to add." />
            <ChipInput label="Locations" placeholder="Add a city" value={prefs.locations} onChange={(v) => setPrefs({ ...prefs, locations: v })} />
          </div>
        ) : null}
        {step === 3 ? (
          <div className="stack">
            <h1 ref={headingRef} tabIndex={-1} className="title-lg">Choose an AI provider</h1>
            <div className="providers" role="radiogroup" aria-label="AI provider" onKeyDown={handleRadioGroupKeyDown}>
              {PROVIDERS.map((p) => <ProviderCard key={p.id} name={p.name} description={p.description} icon={p.icon} isSelected={provider === p.id} tabIndex={provider === p.id ? 0 : -1} onSelect={() => setProvider(p.id)} />)}
            </div>
            {cloud ? <Banner tone="info" icon="info">With cloud providers, post text is sent to that provider.</Banner> : null}
            <p className="body-sm screen__sub">You can add a key and tune this later in AI Settings.</p>
          </div>
        ) : null}
        <div className="onboarding__foot">
          {step > 0 ? <Button variant="ghost" onClick={() => setStep(step - 1)}>Back</Button> : null}
          <span className="spacer" />
          <Button variant="ghost" onClick={step === STEPS.length - 1 ? onDone : () => setStep(step + 1)}>Skip</Button>
          <Button variant="primary" onClick={next}>{step === STEPS.length - 1 ? 'Finish' : 'Continue'}</Button>
        </div>
      </div>
    </div>
  );
}
