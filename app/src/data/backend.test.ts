import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { connect, fetchDevices, fetchPosts, getCustomFeeds, putCustomFeeds } from './backend.ts';
import type { CustomFeed } from './types.ts';

before(async () => {
  Object.defineProperty(globalThis, 'window', { configurable: true, value: {} });
  mockIPC(cmd => {
    assert.equal(cmd, 'backend_info');
    return { status: 'ready', port: 1234, token: '' };
  });
  await connect();
});
after(() => {
  clearMocks();
  Reflect.deleteProperty(globalThis, 'window');
});

const raw = { id: 'first', source: 'linkedin', author: '', text: 'x'.repeat(221), url: null,
  seen_at: '2026-12-18T12:00:00Z', media: [], classification: null };

test('posts follow the server cursor and map raw classifications', async (t) => {
  const item = { ...raw, classification: { category: 'event', summary: 'Workshop', priority: 9, tags: [], corrected: true, taste: 2 } };
  const next = { ...item, id: 'second', classification: { ...item.classification, priority: -1 } };
  const pages = [
    { items: [raw, item], next_cursor: 'page+/=' }, { items: [next], next_cursor: null },
  ];
  const paths: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    const request = new URL(url);
    paths.push(request.pathname + request.search);
    assert.ok(pages.length, 'unexpected extra page');
    return Response.json(pages.shift());
  });
  const [fallback, first, second] = await fetchPosts();
  assert.deepEqual(paths, ['/admin/posts?limit=200', '/admin/posts?limit=200&cursor=page%2B%2F%3D']);
  assert.equal(fallback.author, 'Unknown author');
  assert.equal(fallback.summary, 'x'.repeat(220) + '…');
  assert.equal(first.priority, 5);
  assert.equal(second.priority, 1);
  assert.equal(first.classifier?.corrected, true);
  assert.equal(first.classifier?.taste, 2);
});

test('the newest 5000 posts do not trigger a twenty-sixth page', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => {
    assert.ok(fetch.mock.callCount() <= 25, 'requested too many pages');
    return Response.json({ items: Array(200).fill(raw), next_cursor: 'more' });
  });
  assert.equal((await fetchPosts()).length, 5000);
  assert.equal(fetch.mock.callCount(), 25);
});

test('posts keep the structured opportunity kind', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ items: [{ ...raw, kind: 'hackathon' }], next_cursor: null }));
  const [mapped] = await fetchPosts();
  assert.equal(mapped.kind, 'hackathon');
  assert.equal(mapped.tags[0], 'hackathon');
});

test('workshop deadlines read as closing dates rather than start times', async (t) => {
  const classification = { category: 'event', summary: 'Workshop', priority: 3, deadline: '2027-01-01T00:00:00Z', tags: [] };
  t.mock.method(globalThis, 'fetch', async () => Response.json({ items: [{ ...raw, kind: 'workshop', classification }], next_cursor: null }));
  assert.equal((await fetchPosts())[0].deadlineVerb, 'Closes');
});

test('structured listings expose their labeled location to the interface', async (t) => {
  const text = 'Backend role\nType: Job\nLocation: Dehradun, Uttarakhand, India (in office)\nApplication closes: 2027-01-06T00:00:00+05:30';
  t.mock.method(globalThis, 'fetch', async () => Response.json({ items: [{ ...raw, source: 'unstop', kind: 'job', text }], next_cursor: null }));
  assert.equal((await fetchPosts())[0].location, 'Dehradun, Uttarakhand, India (in office)');
});

test('custom feeds use the backend document shape', async (t) => {
  const feed: CustomFeed = { id: 'hackathons', name: 'Hackathons', icon: 'trophy', sources: ['devfolio'], categories: [], kinds: ['hackathon'], query: '', has_deadline: true };
  const seen: { path: string; method?: string; body?: unknown }[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    seen.push({ path: new URL(url).pathname, method: init?.method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    return Response.json({ feeds: [feed] });
  });
  assert.equal((await getCustomFeeds())[0].id, 'hackathons');
  assert.equal((await putCustomFeeds([feed]))[0].name, 'Hackathons');
  assert.equal(seen[0].path, '/admin/custom-feeds');
  assert.deepEqual(seen[1], { path: '/admin/custom-feeds', method: 'PUT', body: { feeds: [feed] } });
});

test('devices distinguish online, exactly two minutes old, and never seen', async (t) => {
  t.mock.method(Date, 'now', () => Date.parse('2026-12-18T12:00:00Z'));
  const devices = ['2026-12-18T11:58:01Z', '2026-12-18T11:58:00Z', null].map((last_seen_at, id) =>
    ({ id, browser: 'Example', profile_label: 'Test', paired_at: '2026-12-01T12:00:00Z', last_seen_at }));
  t.mock.method(globalThis, 'fetch', async () => Response.json(devices));
  const rows = await fetchDevices();
  assert.deepEqual(rows.map(d => d.online), [true, false, false]);
  assert.equal(rows[2].lastSeen, 'never');
});

test('failed requests keep the status and use a backend detail when available', async (t) => {
  const replies = [Response.json({ detail: 'Temporarily busy' }, { status: 503 }), new Response('busy', { status: 503 })];
  t.mock.method(globalThis, 'fetch', async () => replies.shift());
  await assert.rejects(fetchPosts, { message: 'Temporarily busy', status: 503 });
  await assert.rejects(fetchPosts, { message: 'HTTP 503', status: 503 });
});
