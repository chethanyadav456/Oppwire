import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { extractorForHost, extractors } from '../extractors/index.js';
import { activityTime } from '../extractors/linkedin.js';
import { loadFixture } from './helpers.js';

const parseAll = (site, file, url) => {
  const doc = loadFixture(site, file, url);
  const ex = extractors[site];
  return ex.findPostNodes(doc).map((n) => ex.parse(n));
};

test('x: nested quote is not a separate post, promoted tweet yields null', () => {
  const posts = parseAll('x', 'home.html', 'https://x.com/home');
  assert.equal(posts.length, 3);
  const [a, b, ad] = posts;
  assert.equal(ad, null);
  assert.equal(a.native_id, '1900000000000000001');
  assert.equal(a.source, 'x');
  assert.equal(a.author, 'Alice 🚀');
  assert.equal(a.author_url, 'https://x.com/alice_dev');
  assert.equal(a.text, 'Hiring a Rust engineer.\nApply by Friday #rust');
  assert.equal(a.url, 'https://x.com/alice_dev/status/1900000000000000001');
  assert.equal(a.posted_at, '2026-12-10T09:30:00.000Z');
  assert.deepEqual(a.media, [{ type: 'image', url: 'https://pbs.twimg.com/media/abc.jpg' }]);
  assert.equal(a.extractor_version, '1');
  assert.equal(b.native_id, '1900000000000000002');
  assert.deepEqual(b.media, []);
});

test('x: a quoted tweet lends nothing to the tweet that quotes it', () => {
  const [ad, quote] = parseAll('x', 'quotes.html', 'https://x.com/home');
  assert.equal(ad, null, "a promoted tweet must not take the quoted tweet's permalink");
  assert.equal(quote.native_id, '1900000000000000004');
  assert.equal(quote.author, 'Dave');
  assert.equal(quote.text, '', "an empty caption stays empty, not the quoted tweet's");
  assert.deepEqual(quote.media, [], "the quoted tweet's photo and video are not this post's");
});

test('linkedin: urn id, snowflake timestamp, nested reshare ignored, skeleton and sponsored skipped', () => {
  const doc = loadFixture('linkedin', 'feed.html', 'https://www.linkedin.com/feed/');
  const ex = extractors.linkedin;
  const nodes = ex.findPostNodes(doc);
  assert.equal(nodes.length, 3); // sponsoredContent is not an activity urn
  const [a, b, skeleton] = nodes.map((n) => ex.parse(n));
  assert.equal(skeleton, null);
  assert.equal(a.native_id, '7000000000000000000');
  assert.equal(a.author, 'Jane Doe');
  assert.equal(a.author_url, 'https://www.linkedin.com/in/jane-doe/');
  assert.equal(a.text, 'We are hosting a hackathon on Jan 20.\nPrizes up to $5k. Register now!');
  assert.equal(a.url, 'https://www.linkedin.com/feed/update/urn:li:activity:7000000000000000000/');
  assert.equal(a.posted_at, activityTime('7000000000000000000'));
  assert.match(a.posted_at, /^20\d\d-/);
  assert.equal(a.media.length, 1);
  assert.equal(b.author, 'Acme');
  assert.equal(b.author_url, 'https://www.linkedin.com/company/acme/');
});

test('linkedin: activityTime rejects ids that do not decode to a plausible date', () => {
  assert.equal(activityTime('123'), null);
});

test('instagram: caption is longest non-header text, avatar excluded, sponsored skipped', () => {
  const [a, reel, clip, sponsored] = parseAll('instagram', 'feed.html', 'https://www.instagram.com/');
  assert.equal(sponsored, null);
  assert.equal(a.native_id, 'CxYz123_ab');
  assert.equal(a.author, 'maker.studio');
  assert.equal(a.author_url, 'https://www.instagram.com/maker.studio/');
  assert.match(a.text, /^New workshop on ceramics/);
  assert.equal(a.posted_at, '2026-12-09T18:00:00.000Z');
  assert.deepEqual(a.media, [{ type: 'image', url: 'https://scontent.cdninstagram.com/v/t51.82787-15/post.jpg' }]);
  assert.equal(a.url, 'https://www.instagram.com/p/CxYz123_ab/');
  assert.equal(reel.native_id, 'Reel9_-x');
  assert.equal(reel.text, 'Short reel caption');
  assert.equal(reel.author, 'reel.guy');
  assert.deepEqual(reel.media.at(-1), { type: 'video', url: 'https://www.instagram.com/reel/Reel9_-x/' });
  assert.deepEqual(clip.media, [{ type: 'video', url: 'https://scontent.cdninstagram.com/v/t51.71878-15/poster.jpg' }]);
  assert.equal(reel.posted_at, null);
});

test('linkedin: a video post is flagged, even one with no text', () => {
  const dom = new JSDOM('<div data-urn="urn:li:activity:7300000000000000000"><video src="blob:x"></video></div>', { url: 'https://www.linkedin.com/feed/' });
  const ex = extractors.linkedin;
  const [post] = ex.findPostNodes(dom.window.document).map((n) => ex.parse(n));
  assert.deepEqual(post.media, [{ type: 'video', url: 'https://www.linkedin.com/feed/update/urn:li:activity:7300000000000000000/' }]);
});

test('youtube: watch and shorts ids, ad card skipped', () => {
  const [a, b, ad] = parseAll('youtube', 'home.html', 'https://www.youtube.com/');
  assert.equal(ad, null);
  assert.equal(a.native_id, 'dQw4w9WgXcQ');
  assert.equal(a.text, 'Rust async deep dive');
  assert.equal(a.author, 'RustConf');
  assert.equal(a.author_url, 'https://www.youtube.com/@rustconf');
  assert.equal(a.url, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.equal(b.native_id, 'AbCdEf12345');
  assert.equal(b.text, 'Quick tip\nOne minute on lifetimes.');
});

test('every parsed post satisfies the backend contract', () => {
  const cases = [['x', 'home.html', 'https://x.com/'], ['linkedin', 'feed.html', 'https://www.linkedin.com/'],
    ['instagram', 'feed.html', 'https://www.instagram.com/'], ['youtube', 'home.html', 'https://www.youtube.com/']];
  for (const [site, file, url] of cases) {
    for (const p of parseAll(site, file, url).filter(Boolean)) {
      assert.ok(p.native_id && p.native_id.length <= 256);
      assert.ok(['instagram', 'linkedin', 'x', 'youtube'].includes(p.source));
      for (const u of [p.url, p.author_url, ...p.media.map((m) => m.url)].filter(Boolean)) assert.match(u, /^https?:\/\//);
      assert.ok(p.text.length <= 20000 && p.media.length <= 20);
    }
  }
});

test('host routing', () => {
  assert.equal(extractorForHost('x.com').siteId, 'x');
  assert.equal(extractorForHost('www.linkedin.com').siteId, 'linkedin');
  assert.equal(extractorForHost('m.youtube.com').siteId, 'youtube');
  assert.equal(extractorForHost('example.com'), null);
  assert.equal(extractorForHost('notx.com'), null);
});

test('x: id-suffix timeline markup parses, reposts and quotes are one post, ads yield null', () => {
  const posts = parseAll('x', 'timeline.html', 'https://x.com/home');
  assert.equal(posts.length, 2);
  const [a, ad] = posts;
  assert.equal(ad, null);
  assert.equal(a.native_id, '2132014729333985765');
  assert.equal(a.author, 'Alice');
  assert.equal(a.author_url, 'https://x.com/alice_dev');
  assert.equal(a.text, 'Hiring a Rust engineer.\nApply by Friday');
  assert.equal(a.url, 'https://x.com/alice_dev/status/2132014729333985765');
  assert.equal(a.posted_at, new Date(Number(2132014729333985765n >> 22n) + 1288834974657).toISOString());
  assert.deepEqual(a.media, [
    { type: 'image', url: 'https://pbs.twimg.com/media/abc.jpg' },
    { type: 'video', url: 'https://pbs.twimg.com/amplify_video_thumb/1/img/v.jpg' },
  ]);
});
