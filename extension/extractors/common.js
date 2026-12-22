// Shared DOM helpers. Extractors only READ the DOM; they never click, scroll or navigate.
export const clean = (s) => (s ?? '').replace(/[ \t\u00a0]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();

/** Visible text, keeping emoji (rendered as <img alt>) and line breaks. innerText is avoided: it forces layout. */
export function readText(el) {
  if (!el) return '';
  let out = '';
  const walk = (n) => {
    for (const c of n.childNodes) {
      if (c.nodeType === 3) out += c.data;
      else if (c.nodeName === 'IMG') out += c.getAttribute('alt') ?? '';
      else if (c.nodeName === 'BR') out += '\n';
      else if (c.nodeType === 1) walk(c);
    }
  };
  walk(el);
  return clean(out);
}

export const abs = (href, node) => {
  if (!href) return null;
  try {
    const u = new URL(href, node.ownerDocument.baseURI);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null;
  } catch { return null; }
};

export const first = (node, selector) => (selector ? node.querySelector(selector) : null);

/** Keeps only outermost matches, so a quoted/reshared post doesn't also appear as its own post. */
export function outermost(nodes) {
  const set = new Set(nodes);
  return nodes.filter((n) => { for (let p = n.parentElement; p; p = p.parentElement) if (set.has(p)) return false; return true; });
}

export const iso = (v) => { const d = new Date(v); return Number.isNaN(d.getTime()) ? null : d.toISOString(); };

export function makePost(extractor, fields) {
  return {
    source: extractor.siteId,
    author: '', author_url: null, text: '', media: [], url: null, posted_at: null,
    ...fields,
    seen_at: new Date().toISOString(),
    extractor_version: extractor.version,
  };
}
