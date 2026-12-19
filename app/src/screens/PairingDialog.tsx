import { useEffect, useRef } from 'react';
import { PAIR_STEPS, PAIR_TOTAL, usePairingCode } from '../app/usePairingCode';
import { useStore } from '../data/store';
import { copyText } from '../lib/clipboard';
import { Button, Dialog, PairingCode } from '../ui';
import { ExtensionInstall } from './ExtensionInstall';

/** Shows a pairing code with a 5-minute countdown the parent ticks every second, and closes when a new browser connects. */
export function PairingDialog({ onClose }: { onClose: () => void }) {
  const { mode, devices, refreshDevices, toast } = useStore();
  const { code, secondsLeft, error, regenerate } = usePairingCode();
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const known = useRef(new Set(devices.map((d) => String(d.id))));

  // Watch for the extension connecting. Mock mode has no extension, so it simulates one after a few seconds.
  useEffect(() => {
    let done = false;
    const t = setInterval(async () => {
      if (done) return;
      const list = await refreshDevices().catch(() => []);
      const fresh = list.find((d) => !known.current.has(String(d.id)));
      if (fresh) { done = true; toast({ title: 'Browser paired', body: fresh.name, tone: 'ok' }); closeRef.current(); }
    }, 2000);
    const sim = mode === 'mock' ? setTimeout(() => { done = true; toast({ title: 'Browser paired', body: 'Chrome on MacBook Pro', tone: 'ok' }); closeRef.current(); }, 9000) : undefined;
    return () => { done = true; clearInterval(t); if (sim) clearTimeout(sim); };
  }, [mode, refreshDevices, toast]);

  return (
    <Dialog title="Pair new browser" description="Oppwire only accepts posts from browsers you pair." onClose={onClose}
      footer={<Button variant="ghost" onClick={onClose}>Cancel</Button>}>
      <details><summary className="body-sm">Extension not installed yet?</summary><ExtensionInstall /></details>
      {error ? <p className="body-sm" role="alert">{error}</p> : (
        <PairingCode code={code} secondsLeft={secondsLeft} totalSeconds={PAIR_TOTAL} steps={PAIR_STEPS}
          onCopy={() => void copyText(code, toast, { copied: 'Code copied', failed: 'Could not copy code' })} onRegenerate={() => void regenerate()} />
      )}
    </Dialog>
  );
}
