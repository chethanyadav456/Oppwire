// Step-by-step trace of the capture path (injected -> scanned -> parsed -> sent -> received -> queued -> flushed).
// Only in an unpacked build (no update_url); a store build stays silent.
export const dev = () => { const m = globalThis.chrome?.runtime?.getManifest?.(); return !!m && !('update_url' in m); };
// eslint-disable-next-line no-console -- the dev trace channel is the console by design
export const trace = (step, detail) => { if (dev()) console.debug(`[oppwire] ${step}`, detail ?? ''); };
