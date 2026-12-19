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
  assert.equal(posts.length, 5);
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
  assert.equal(nodes.length, 7); // sponsoredContent is not an activity urn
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
  assert.equal(posts.length, 4);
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

test('instagram: carousel images, comment spans, dotted/underscored handle, explore and reels skipped', () => {
  const posts = parseAll('instagram', 'feed.html', 'https://www.instagram.com/');
  assert.equal(posts.length, 5);
  const carousel = posts[4];
  assert.equal(carousel.native_id, 'Carousel_1-xy');
  assert.equal(carousel.author, 'maker.studio_42');
  assert.notEqual(carousel.author, 'explore');
  assert.notEqual(carousel.author, 'reels');
  assert.equal(carousel.author_url, 'https://www.instagram.com/maker.studio_42/');
  assert.equal(carousel.text, 'Swipe through the studio carousel, three new pieces today.');
  assert.equal(carousel.posted_at, '2026-12-11T10:00:00.000Z');
  assert.equal(carousel.url, 'https://www.instagram.com/p/Carousel_1-xy/');
  assert.deepEqual(carousel.media, [
    { type: 'image', url: 'https://scontent.cdninstagram.com/v/t51.82787-15/slide1.jpg' },
    { type: 'image', url: 'https://scontent.cdninstagram.com/v/t51.82787-15/slide2.jpg' },
    { type: 'image', url: 'https://scontent.cdninstagram.com/v/t51.82787-15/slide3.jpg' },
  ]);
});

test('linkedin: shared article image, multi-image, video poster and fallback selectors', () => {
  const doc = loadFixture('linkedin', 'feed.html', 'https://www.linkedin.com/feed/');
  const ex = extractors.linkedin;
  const posts = ex.findPostNodes(doc).map((n) => ex.parse(n));
  const article = posts[3];
  assert.equal(article.native_id, '7310000000000000000');
  assert.equal(article.author, 'Sam Sample');
  assert.equal(article.author_url, 'https://www.linkedin.com/in/sam-sample/');
  assert.equal(article.text, 'Sharing a write-up on synthetic fixtures.');
  assert.equal(article.posted_at, activityTime('7310000000000000000'));
  assert.deepEqual(article.media, [{ type: 'image', url: 'https://media.licdn.com/dms/image/article.jpg' }]);
  const multi = posts[4];
  assert.equal(multi.native_id, '7320000000000000000');
  assert.equal(multi.author, 'Photo Person');
  assert.deepEqual(multi.media, [
    { type: 'image', url: 'https://media.licdn.com/dms/image/p1.jpg' },
    { type: 'image', url: 'https://media.licdn.com/dms/image/p2.jpg' },
    { type: 'image', url: 'https://media.licdn.com/dms/image/p3.jpg' },
  ]);
  const video = posts[5];
  assert.equal(video.native_id, '7330000000000000000');
  assert.equal(video.author, 'Video Person');
  assert.equal(video.text, '');
  assert.deepEqual(video.media, [{ type: 'video', url: 'https://media.licdn.com/dms/video/poster.jpg' }]);
  const fallback = posts[6];
  assert.equal(fallback.native_id, '7340000000000000000');
  assert.equal(fallback.author, 'Fallback Person');
  assert.equal(fallback.author_url, 'https://www.linkedin.com/in/fallback-person/');
  assert.equal(fallback.text, 'Fallback description selector text.');
  assert.deepEqual(fallback.media, []);
});

test('x: multi-image tweet and data-testid videoPlayer', () => {
  const posts = parseAll('x', 'home.html', 'https://x.com/home');
  const [, , , photos, video] = posts;
  assert.equal(photos.native_id, '1900000000000000005');
  assert.equal(photos.author, 'Photo Dev');
  assert.equal(photos.text, 'Four angles of the same build');
  assert.equal(photos.url, 'https://x.com/photo_dev/status/1900000000000000005');
  assert.deepEqual(photos.media, [
    { type: 'image', url: 'https://pbs.twimg.com/media/p1.jpg' },
    { type: 'image', url: 'https://pbs.twimg.com/media/p2.jpg' },
    { type: 'image', url: 'https://pbs.twimg.com/media/p3.jpg' },
    { type: 'image', url: 'https://pbs.twimg.com/media/p4.jpg' },
  ]);
  assert.equal(video.native_id, '1900000000000000006');
  assert.equal(video.author, 'Video Dev');
  assert.deepEqual(video.media, [{ type: 'video', url: 'https://pbs.twimg.com/ext_tw_video_thumb/2/pu/img/v2.jpg' }]);
});

test('x: empty display name falls back to the handle, multi-photo attachments', () => {
  const posts = parseAll('x', 'timeline.html', 'https://x.com/home');
  assert.equal(posts.length, 4);
  const [, , quiet, photos] = posts;
  assert.equal(quiet.native_id, '2132014729333985766');
  assert.equal(quiet.author, 'quiet_handle');
  assert.equal(quiet.author_url, 'https://x.com/quiet_handle');
  assert.equal(quiet.text, 'No display name, handle only');
  assert.equal(photos.native_id, '2132014729333985767');
  assert.deepEqual(photos.media, [
    { type: 'image', url: 'https://pbs.twimg.com/media/t1.jpg' },
    { type: 'image', url: 'https://pbs.twimg.com/media/t2.jpg' },
  ]);
});

test('youtube: grid renderer, description-text snippet, shorts in rich item, full watch urls', () => {
  const posts = parseAll('youtube', 'home.html', 'https://www.youtube.com/');
  const [, , , grid, short] = posts;
  assert.equal(grid.native_id, 'GridVid1234');
  assert.equal(grid.author, 'Grid Channel');
  assert.equal(grid.author_url, 'https://www.youtube.com/@gridchannel');
  assert.equal(grid.text, 'Grid layout tips\nA description rendered by the grid card.');
  assert.equal(grid.url, 'https://www.youtube.com/watch?v=GridVid1234');
  assert.deepEqual(grid.media, [{ type: 'image', url: 'https://i.ytimg.com/vi/GridVid1234/hqdefault.jpg' }]);
  assert.equal(short.native_id, 'NestedSh0rt');
  assert.equal(short.author, 'Shorts Channel');
  assert.equal(short.author_url, 'https://www.youtube.com/@shortschan');
  assert.equal(short.text, 'Nested short');
  assert.equal(short.url, 'https://www.youtube.com/watch?v=NestedSh0rt');
});
