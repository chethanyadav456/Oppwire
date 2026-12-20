import { RUN_ALARM } from '../background/scheduler.js';
import { checkHealth } from '../lib/api.js';
import { pair, unpair } from '../lib/pairing.js';
import { queuedCount } from '../lib/queue.js';
import { SITES, SPEEDS, getSettings, getStatus, getToken, setSettings } from '../lib/settings.js';

document.documentElement.dataset.theme = matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
const NAMES = { instagram: 'Instagram', linkedin: 'LinkedIn', x: 'X', youtube: 'YouTube' };
const $ = (id) => document.getElementById(id);
// Never overwrite a field the person is typing in: render() re-runs every few seconds.
const setVal = (el, v) => { if (document.activeElement !== el) el.value = v; };
const patchAuto = (auto) => setSettings({ auto });
const refreshBadge = () => chrome.runtime.sendMessage({ type: 'refresh' }).catch(() => {/* empty */});

async function render() {
  const [token, status, settings, queued, health] = await Promise.all([getToken(), getStatus(), getSettings(), queuedCount(), checkHealth()]);
  if (!$('save-port').disabled) setVal($('port'), settings.port);
  $('queued').textContent = queued;
  const paired = !!token && !status.authFailed;
  $('pair-toggle').hidden = paired;
  if (paired) setPairOpen(false);
  $('unpair').disabled = !token;
  let text; let cls = 'bad';
  if (!health.ok) text = `Backend not reachable on port ${settings.port} (${health.error}). Is the Oppwire app running?`;
  else if (!token) text = 'Backend is up, but this browser is not paired.';
  else if (status.authFailed) text = 'Backend rejected this browser (revoked?). Pair again.';
  else { text = `Connected${status.lastFlushAt ? `, last sync ${new Date(status.lastFlushAt).toLocaleTimeString()}` : ''}.`; cls = 'ok'; }
  $('status').textContent = text;
  $('status').className = cls;
  for (const s of SITES) siteBoxes[s].checked = settings.sites[s]; // built once, so keyboard focus survives a refresh
  $('overlay').checked = settings.overlay;
  const { auto } = settings;
  const alarm = auto.enabled && auto.everyHours > 0
    ? await chrome.alarms?.get?.(RUN_ALARM)?.catch(() => null)
    : null;
  renderAuto(auto, (await chrome.storage.local.get('autorun')).autorun, alarm);
}

const siteBoxes = {/* empty */};
function buildSites() {
  $('sites').replaceChildren(...SITES.map((s) => {
    const label = document.createElement('label');
    label.className = 'switch-row';
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.className = 'switch';
    box.addEventListener('change', () => setSettings({ sites: { [s]: box.checked } }));
    label.append(box, NAMES[s]);
    box.setAttribute('role', 'switch');
    siteBoxes[s] = box;
    return label;
  }));
}

const autoRows = {/* empty */};
function buildAuto() {
  $('auto-sites').replaceChildren(...SITES.map((s) => {
    const row = document.createElement('div');
    row.className = 'auto-site';
    const label = document.createElement('label');
    const box = document.createElement('input');
    box.type = 'checkbox'; box.className = 'switch'; box.setAttribute('role', 'switch');
    box.addEventListener('change', () => patchAuto({ sites: { [s]: { enabled: box.checked } } }));
    label.append(box, NAMES[s]);
    const n = document.createElement('input');
    n.type = 'number'; n.min = 1; n.max = 1000; n.title = `Posts to collect on ${NAMES[s]}`; n.setAttribute('aria-label', `${NAMES[s]} posts to collect`);
    n.addEventListener('change', () => { const v = Math.floor(Number(n.value)); if (v >= 1 && v <= 1000) patchAuto({ sites: { [s]: { target: v } } }); });
    row.append(label, n, Object.assign(document.createElement('span'), { className: 'hint', textContent: 'posts' }));
    autoRows[s] = { box, n };
    return row;
  }));
  $('auto-enabled').addEventListener('change', (e) => patchAuto({ enabled: e.target.checked }));
  $('auto-startup').addEventListener('change', (e) => patchAuto({ onStartup: e.target.checked }));
  $('auto-speed').addEventListener('change', (e) => SPEEDS.includes(e.target.value) && patchAuto({ speed: e.target.value }));
  $('auto-hours').addEventListener('change', (e) => { const v = Math.floor(Number(e.target.value)); if (v >= 0 && v <= 168) patchAuto({ everyHours: v }); });
}

function renderAuto(auto, run, alarm) {
  $('auto-enabled').checked = auto.enabled;
  $('auto-startup').checked = auto.onStartup;
  $('auto-speed').value = auto.speed;
  setVal($('auto-hours'), auto.everyHours);
  for (const s of SITES) { autoRows[s].box.checked = auto.sites[s].enabled; setVal(autoRows[s].n, auto.sites[s].target); }
  const running = run?.state === 'running';
  $('auto-run').disabled = running || !auto.enabled || !SITES.some((s) => auto.sites[s].enabled);
  $('auto-stop').disabled = !running;
  const lines = [];
  if (run) {
    const head = running ? 'Running' : run.state === 'done' ? 'Last run: done' : `Last run: stopped (${run.reason})`;
    lines.push([head, '']);
    for (const s of SITES) {
      const r = run.results?.[s]; const cur = run.current?.site === s ? run.current : null;
      if (cur) lines.push([NAMES[s], `scrolling, ${cur.collected} of ${cur.target}`]);
      else if (r) lines.push([NAMES[s], `${r.collected} collected, ${r.status === 'done' ? 'done' : `stopped (${r.reason})`}`]);
    }
  }
  if (alarm?.scheduledTime) lines.push(['Next auto run', new Date(alarm.scheduledTime).toLocaleString()]);
  $('auto-status').replaceChildren(...lines.map(([a, b]) => {
    const d = document.createElement('div');
    d.append(Object.assign(document.createElement('span'), { textContent: a }), Object.assign(document.createElement('span'), { textContent: b }));
    return d;
  }));
}

$('auto-run').addEventListener('click', async () => {
  const r = await chrome.runtime.sendMessage({ type: 'auto-run' }).catch((e) => ({ ok: false, error: e.message }));
  $('auto-msg').textContent = r?.ok ? '' : r?.error ?? 'Could not start.';
  await render();
});
$('auto-stop').addEventListener('click', async () => { await chrome.runtime.sendMessage({ type: 'auto-stop' }).catch(() => {/* empty */}); await render(); });

$('save-port').addEventListener('click', async () => {
  const input = $('port');
  const message = $('port-msg');
  const port = Number(input.value);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    message.textContent = 'Port must be a whole number from 1024 to 65535.';
    return;
  }
  $('save-port').disabled = true;
  message.textContent = '';
  try {
    await setSettings({ port });
  } catch {
    if (Number(input.value) === port) message.textContent = 'Could not save the port. Try again.';
    return;
  } finally {
    $('save-port').disabled = false;
  }
  if (Number(input.value) !== port) return;
  message.textContent = `Saved. Using port ${port}.`;
  await render();
});
$('port').addEventListener('input', () => { $('port-msg').textContent = ''; });

function setPairOpen(open) {
  $('pair-pop').hidden = !open;
  $('pair-toggle').setAttribute('aria-expanded', String(open));
  if (open) $('code').focus();
}

$('pair-toggle').addEventListener('click', () => setPairOpen($('pair-pop').hidden));
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || $('pair-pop').hidden) return;
  setPairOpen(false);
  $('pair-toggle').focus();
});
$('pair').addEventListener('click', async () => {
  $('pair-msg').textContent = '';
  try { await pair($('code').value, $('profile').value); $('code').value = ''; await refreshBadge(); } catch (e) { $('pair-msg').textContent = e.message; }
  await render();
});
$('flush').addEventListener('click', async () => {
  // The worker owns the upload, queue removal and badge even if this popup closes.
  const result = await chrome.runtime.sendMessage({ type: 'flush-now' }).catch(() => null);
  const parts = result ? [`${result.sent ?? 0} sent`] : ['no response from the worker'];
  if (result?.dropped) parts.push(`${result.dropped} dropped`);
  if (result?.reason && result.reason !== 'ok') parts.push(result.reason);
  $('flush-msg').textContent = `Flush: ${parts.join(', ')}.`;
  await render();
});
$('unpair').addEventListener('click', async () => { await unpair(); await refreshBadge(); await render(); });

$('overlay').addEventListener('change', (e) => setSettings({ overlay: e.target.checked }));
buildSites();
buildAuto();
render();
setInterval(render, 5000);
$('code').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('pair').click(); });
