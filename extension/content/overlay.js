// Debug overlay: per-post state outlines and a corner panel, drawn inside a closed Shadow DOM on a fixed layer.
// It never touches the page's own elements, so removing it leaves the page exactly as it was.
const COLORS = { detected: '#8a958f', parsing: '#e9cf5c', parsed: '#7fd49b', failed: '#ff8f87' };
const LABEL = { detected: 'detected', parsing: 'parsing…', parsed: 'parsed ✓', failed: 'failed ✗' };
const DWELL_MS = 350; // keep "parsing" on screen long enough to be seen; the parse itself takes microseconds
const LOG_MAX = 5;

const CSS = `
:host { all: initial; }
.layer { position: fixed; inset: 0; pointer-events: none; font: 11px/1 system-ui, sans-serif; }
.box { position: fixed; box-sizing: border-box; border: 2px solid var(--c); border-radius: 6px; pointer-events: none; }
.box.current { border-width: 4px; background: color-mix(in srgb, var(--c) 12%, transparent); box-shadow: 0 0 0 2px #000a; }
.badge { position: absolute; top: -1px; left: -1px; padding: 3px 6px; border-radius: 6px 0 6px 0; background: var(--c); color: #0b0f0d; font-weight: 600; pointer-events: auto; cursor: default; white-space: nowrap; }
.panel { position: fixed; right: 16px; bottom: 16px; width: 290px; box-sizing: border-box; padding: 10px 12px; border-radius: 10px; background: #101513f2; color: #e7ece8; border: 1px solid #252e29; box-shadow: 0 8px 24px #00000080; pointer-events: auto; font: 12px/1.45 system-ui, sans-serif; }
.panel h4 { margin: 0 0 6px; font: 600 12px/1.3 system-ui, sans-serif; display: flex; justify-content: space-between; align-items: center; color: #a3e635; }
.panel button { all: unset; cursor: pointer; padding: 0 6px; color: #a2ada6; }
.row { display: flex; justify-content: space-between; gap: 8px; }
.row span:first-child { color: #a2ada6; }
.bar { height: 4px; margin: 4px 0 6px; border-radius: 2px; background: #252e29; overflow: hidden; }
.bar i { display: block; height: 100%; background: #a3e635; width: 0; }
.log { margin: 6px 0 0; padding: 0; list-style: none; border-top: 1px solid #252e29; padding-top: 6px; }
.log li { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: #c9d2cc; }
.log b { font-weight: 600; color: #e7ece8; }
.collapsed .body { display: none; }
`;

const el = (doc, tag, cls, text) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

export function createOverlay({
  site, getInfo, doc = document, win = window, IO = IntersectionObserver,
  raf = requestAnimationFrame, later = setTimeout, every = setInterval, stopEvery = clearInterval, now = Date.now,
}) {
  const host = doc.createElement('div');
  host.id = 'oppwire-overlay';
  host.style.cssText = 'all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483647;';
  const shadow = host.attachShadow({ mode: 'closed' });
  shadow.append(Object.assign(doc.createElement('style'), { textContent: CSS }));
  const layer = el(doc, 'div', 'layer');
  const panel = el(doc, 'aside', 'panel');
  const head = el(doc, 'h4'); const title = el(doc, 'span', '', 'Oppwire debug'); const toggle = el(doc, 'button', '', '–');
  head.append(title, toggle);
  const body = el(doc, 'div', 'body');
  const rows = {/* empty */};
  for (const k of ['platform', 'pairing', 'auto', 'counts']) { const r = el(doc, 'div', 'row'); const v = el(doc, 'span'); r.append(el(doc, 'span', '', k === 'counts' ? 'posts' : k === 'auto' ? 'auto-scroll' : k), v); rows[k] = v; body.append(r); }
  const bar = el(doc, 'div', 'bar'); const fill = el(doc, 'i'); bar.append(fill);
  const log = el(doc, 'ul', 'log');
  body.insertBefore(bar, rows.counts.parentNode); body.append(log);
  panel.append(head, body);
  shadow.append(layer, panel);
  const setCollapsed = (collapsed) => {
    panel.classList.toggle('collapsed', collapsed);
    toggle.textContent = collapsed ? '+' : '–';
    toggle.setAttribute('aria-expanded', String(!collapsed));
    toggle.setAttribute('aria-label', collapsed ? 'Expand panel' : 'Collapse panel');
  };
  toggle.addEventListener('click', () => setCollapsed(!panel.classList.contains('collapsed')));
  setCollapsed(false);
  doc.documentElement.append(host);

  const tracked = new Map(); // node -> { state, reason, shownAt, box }
  const visible = new Set();
  const recent = []; // { id, author, line }
  let frame = false;
  let destroyed = false;

  const io = new IO((entries) => {
    for (const e of entries) {
      if (e.isIntersecting) visible.add(e.target);
      else if (!e.target.isConnected) forget(e.target);
      else { visible.delete(e.target); drop(e.target); }
    }
    schedule();
  });

  function drop(node) { const t = tracked.get(node); if (t?.box) { t.box.remove(); t.box = null; } }
  function forget(node) { visible.delete(node); drop(node); tracked.delete(node); io.unobserve?.(node); }
  // Virtualized feeds often detach a post after it has already scrolled out of view, so no observer entry says it left.
  function prune() { for (const node of tracked.keys()) if (!node.isConnected) forget(node); }

  function schedule() {
    if (frame || destroyed) return;
    frame = true;
    raf(() => {
      frame = false;
      if (destroyed) return;
      const info = getInfo();
      for (const node of visible) {
        const t = tracked.get(node);
        if (!t) continue;
        if (!node.isConnected) { forget(node); continue; }
        const r = node.getBoundingClientRect();
        if (!t.box) { t.box = el(doc, 'div', 'box'); t.badge = el(doc, 'div', 'badge'); t.box.append(t.badge); layer.append(t.box); }
        t.box.style.cssText = `--c:${COLORS[t.state]};left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px`;
        t.box.classList.toggle('current', t.state === 'parsing' && info.auto.state === 'running');
        t.badge.textContent = LABEL[t.state];
        t.badge.title = t.reason ?? '';
      }
    });
  }

  function apply(node, state, info) {
    const t = tracked.get(node);
    if (!t) return;
    t.state = state; t.reason = info?.reason ?? null; t.pending = null;
    if (state === 'parsed' && info?.post) {
      const id = `${info.post.source}:${info.post.native_id}`;
      if (!recent.some((x) => x.id === id)) {
        recent.unshift({ id, author: info.post.author || 'Unknown', line: (info.post.text || '').split('\n').find((l) => l.trim()) ?? '(no text)' });
        recent.length = Math.min(recent.length, LOG_MAX);
        renderPanel();
      }
    }
    schedule();
  }

  function renderPanel() {
    const i = getInfo();
    rows.platform.textContent = site;
    rows.pairing.textContent = i.paired;
    rows.auto.textContent = i.auto.state === 'off' ? 'off' : `${i.auto.state}, ${i.auto.collected}/${i.auto.target}`;
    fill.style.width = i.auto.state === 'off' ? '0' : `${Math.min(100, (i.auto.collected / i.auto.target) * 100)}%`;
    const s = i.stats;
    rows.counts.textContent = `seen ${s.seen} · parsed ${s.parsed} · failed ${s.failed} · sent ${i.sent} · new ${i.stored}`;
    log.replaceChildren(...recent.map((r) => { const li = el(doc, 'li'); li.append(el(doc, 'b', '', r.author), ` ${r.line}`); li.title = `${r.author}: ${r.line}`; return li; }));
  }

  const timer = every(() => { prune(); renderPanel(); }, 500);
  const onScroll = () => schedule();
  win.addEventListener('scroll', onScroll, { capture: true, passive: true });
  win.addEventListener('resize', onScroll, { passive: true });
  renderPanel();

  return {
    onState(node, state, info) {
      if (destroyed) return;
      let t = tracked.get(node);
      if (!t) { t = { state, reason: null, shownAt: 0, box: null, pending: null }; tracked.set(node, t); io.observe(node); }
      if (state === 'parsing') { t.state = 'parsing'; t.shownAt = now(); schedule(); return; }
      const wait = t.state === 'parsing' ? DWELL_MS - (now() - t.shownAt) : 0;
      if (wait > 0) { const token = (t.pending = {/* empty */}); later(() => { if (t.pending === token && !destroyed) apply(node, state, info); }, wait); } else apply(node, state, info);
    },
    destroy() {
      destroyed = true;
      stopEvery(timer);
      io.disconnect();
      win.removeEventListener('scroll', onScroll, { capture: true });
      win.removeEventListener('resize', onScroll);
      host.remove();
    },
  };
}
