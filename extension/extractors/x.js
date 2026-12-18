import selectors from './x.selectors.json' with { type: 'json' };
import { abs, iso, makePost, outermost, readText } from './common.js';

// A quote-tweet nests the quoted tweet's <article> in a link frame inside its own. A repost's inner <article> (newer
// markup) is not in a frame: it is the post itself, so it is kept.
const quotes = (node) => [...node.querySelectorAll(selectors.postNode)].filter((a) => {
  for (let p = a.parentElement; p && p !== node; p = p.parentElement) if (p.matches(selectors.quoteFrame)) return true;
  return false;
});
/** Matches that belong to this post, not to a tweet it quotes. */
const own = (node, selector) => {
  const quoted = quotes(node);
  return [...node.querySelectorAll(selector)].filter((el) => !quoted.some((q) => q.contains(el)));
};

export const extractor = {
  siteId: 'x',
  version: '1',
  findPostNodes: (root) => outermost([...root.querySelectorAll(selectors.postNode)]),
  parse(node) {
    // A promoted tweet has no permalink of its own, so the quoted tweet's must not be taken for it.
    const [time] = own(node, selectors.time);
    const link = time?.closest('a');
    const m = link?.getAttribute('href')?.match(/\/status\/(\d+)/);
    if (!m) return null; // promoted tweets and placeholders have no permalink
    const [userEl] = own(node, selectors.user);
    const profile = userEl?.querySelector('a[href^="/"]');
    return makePost(extractor, {
      native_id: m[1],
      author: readText(profile) || profile?.getAttribute('href')?.slice(1) || '',
      author_url: abs(profile?.getAttribute('href'), node),
      text: readText(own(node, selectors.text)[0]),
      media: [
        ...own(node, selectors.image).map((i) => ({ type: 'image', url: abs(i.getAttribute('src'), node) })),
        ...own(node, selectors.video).map((v) => ({ type: 'video', url: abs(v.getAttribute('poster'), node) })),
      ].filter((x) => x.url),
      url: abs(link.getAttribute('href'), node),
      // Newer markup has no datetime attribute; the tweet id is a snowflake that carries the time.
      posted_at: iso(time.getAttribute('datetime') ?? Number(BigInt(m[1]) >> 22n) + 1288834974657),
    });
  },
};
