import { useCallback, useEffect, useRef, useState } from 'react';
import * as backend from '../data/backend';
import { useStore } from '../data/store';

export const PAIR_TOTAL = 300;
export const PAIR_STEPS = ['Install the Oppwire extension, if you have not yet.', 'Click the extension icon and choose Pair.', 'Enter this code before it expires.'];

/** The single pairing-code flow, used by onboarding and by the Sources dialog: fetch a code, count it down, regenerate. */
export function usePairingCode(active = true) {
  const { mode, connection } = useStore();
  const [code, setCode] = useState('');
  const [expires, setExpires] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);

  const generate = useCallback(async () => {
    if (busy.current) return; // one request at a time, so a re-render cannot fetch two codes
    busy.current = true;
    setError(null);
    try {
      if (mode === 'live') { const r = await backend.createPairingCode(); setCode(r.code); setExpires(Date.parse(r.expires_at)); }
      else { setCode(String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0')); setExpires(Date.now() + PAIR_TOTAL * 1000); }
    } catch (e) { setCode(''); setError((e as Error).message); } finally { busy.current = false; }
  }, [mode]);

  // Live, wait for the backend: asking while it is still starting fails, and it is asked again once it is online.
  const ready = mode !== 'live' || connection === 'online';
  useEffect(() => { if (active && ready && !code) void generate(); }, [active, ready, code, generate]);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);

  return { code, secondsLeft: Math.max(0, Math.round((expires - now) / 1000)), error, regenerate: generate };
}
