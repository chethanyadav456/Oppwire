// All durable state lives in chrome.storage.local. No module-level mutable state anywhere in the extension.
export const SITES = ['instagram', 'linkedin', 'x', 'youtube'];
export const DEFAULT_PORT = 47821;
const store = () => globalThis.chrome.storage.local;

export const SPEEDS = ['slow', 'normal', 'fast'];
const AUTO_DEFAULT = { enabled: false, onStartup: false, everyHours: 0, speed: 'normal' };
const AUTO_SITE_DEFAULT = { enabled: false, target: 50 };

export async function getSettings() {
  const { settings = {/* empty */} } = await store().get('settings');
  const sites = Object.fromEntries(SITES.map((s) => [s, settings.sites?.[s] ?? true]));
  const auto = { ...AUTO_DEFAULT, ...settings.auto };
  auto.sites = Object.fromEntries(SITES.map((s) => [s, { ...AUTO_SITE_DEFAULT, ...settings.auto?.sites?.[s] }]));
  return { port: settings.port ?? DEFAULT_PORT, sites, auto, overlay: settings.overlay ?? false };
}

export async function setSettings(patch) {
  const cur = await getSettings();
  const auto = { ...cur.auto, ...patch.auto, sites: { ...cur.auto.sites } };
  for (const [s, v] of Object.entries(patch.auto?.sites ?? {/* empty */})) auto.sites[s] = { ...auto.sites[s], ...v };
  const next = { ...cur, ...patch, sites: { ...cur.sites, ...patch.sites }, auto };
  await store().set({ settings: next });
  return next;
}

export async function getToken() {
  return (await store().get('token')).token ?? null;
}
export const setToken = (token) => store().set({ token });
export const clearToken = () => store().remove('token');

const STATUS_DEFAULT = { backend: 'unknown', failures: 0, backoffUntil: 0, lastError: null, lastFlushAt: null, authFailed: false };
export async function getStatus() {
  return { ...STATUS_DEFAULT, ...(await store().get('status')).status };
}
export async function setStatus(patch) {
  // Popup health checks and worker flushes patch the same storage entry.
  const update = async () => {
    const next = { ...(await getStatus()), ...patch };
    await store().set({ status: next });
    return next;
  };
  const locks = globalThis.navigator?.locks;
  return locks ? locks.request('oppwire-status', update) : update();
}
