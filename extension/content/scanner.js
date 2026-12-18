// Finds post nodes as the page grows and parses each one as soon as it is in the DOM, so a virtualized feed
// cannot remove it before it is read. Reads only: scrolling is done by autoscroll.js, never here.
const MAX_ATTEMPTS = 5;

export function createScanner({
  extractor, getRoot = () => document.body, send,
  MO = MutationObserver, later = setTimeout,
  throttleMs = 200, sweepMs = 2000, log = null, onState = null,
}) {
  const nodes = new WeakMap(); // post node -> { parsed, attempts, dirty, failed }
  const seenKeys = new Set(); // in-page dedupe; the service worker keeps the durable one
  const touched = new Set(); // elements mutated since the last scan
  const stats = { seen: 0, parsed: 0, failed: 0 };
  let root = null;
  let stopped = false;
  let queued = false;
  let replayAll = false;

  const NO_ID = 'No post id found (ad, promoted post, or still loading)';
  const emit = (node, state, info) => { try { onState?.(node, state, info); } catch { /* the overlay must never break parsing */ } };
  const tryParse = (node) => {
    try { return { post: extractor.parse(node) }; } catch (e) { return { error: `Extractor error: ${e?.message ?? e}` }; } // a broken selector must never break the host page
  };

  // sweep=true also retries nodes that were still hydrating; mutation scans only look at new or changed nodes.
  function scan(sweep) {
    for (const el of touched) for (let p = el; p; p = p.parentElement) { const st = nodes.get(p); if (st) { st.dirty = true; break; } }
    touched.clear();
    const out = [];
    for (const node of extractor.findPostNodes(root)) {
      let st = nodes.get(node);
      if (!st) { st = { parsed: false, attempts: 0, dirty: false, failed: false }; nodes.set(node, st); stats.seen++; emit(node, 'detected'); }
      else if (st.dirty) { st.dirty = false; st.attempts = 0; st.failed = false; st.parsed = false; emit(node, 'detected'); } // recycled or re-rendered node
      else if (replayAll) { emit(node, st.parsed ? 'parsed' : st.failed ? 'failed' : 'detected', { post: st.post, reason: st.reason }); continue; }
      else if (st.parsed || !sweep || st.attempts >= MAX_ATTEMPTS) continue;
      emit(node, 'parsing');
      const { post, error } = tryParse(node);
      if (!post) {
        st.attempts++;
        if (st.attempts >= MAX_ATTEMPTS && !st.failed) {
          st.failed = true; st.reason = error ?? NO_ID;
          if (!st.counted) { st.counted = true; stats.failed++; } // a node that fails again after a mutation is still one failed node
          emit(node, 'failed', { reason: st.reason });
        }
        else if (!st.failed) emit(node, 'detected', { reason: error ?? `Waiting for content (attempt ${st.attempts})` });
        continue;
      }
      st.parsed = true; st.post = post;
      if (st.counted) { st.counted = false; stats.failed--; } // it parsed after all
      emit(node, 'parsed', { post });
      const key = `${post.source}:${post.native_id}:${post.extractor_version}`;
      // Mirrors queue.js: a player that mounts after the first scan has to get the post through once more.
      const video = post.media?.some((m) => m.type === 'video') ? `${key}:video` : null;
      if (seenKeys.has(video ?? key)) continue;
      if (!seenKeys.has(key)) stats.parsed++;
      seenKeys.add(key);
      if (video) seenKeys.add(video);
      out.push(post);
    }
    if (out.length) send(out);
    if (log && (out.length || sweep)) log(extractor.siteId, { ...stats });
  }

  function schedule() {
    if (queued || stopped) return;
    queued = true;
    later(() => { queued = false; if (!stopped) scan(false); }, throttleMs); // throttle, not debounce: a constantly mutating feed still gets scanned
  }

  const mo = new MO((records) => {
    for (const r of records ?? []) touched.add(r.target.nodeType === 1 ? r.target : r.target.parentElement);
    schedule();
  });
  const attach = () => { root = getRoot(); mo.observe(root, { childList: true, subtree: true, characterData: true }); };
  attach();
  scan(false);

  // Safety net: retries nodes that were still hydrating, and re-attaches after an SPA navigation swaps the root.
  const tick = () => {
    if (stopped) return;
    if (getRoot() !== root) { mo.disconnect(); attach(); }
    scan(true);
    later(tick, sweepMs);
  };
  later(tick, sweepMs);

  return {
    stats: () => ({ ...stats }),
    replay() { replayAll = true; scan(false); replayAll = false; }, // re-announce every known node, for an overlay switched on mid-session
    stop() { stopped = true; mo.disconnect(); },
  };
}
