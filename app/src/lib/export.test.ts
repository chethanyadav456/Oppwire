import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Post } from '../data/types.ts';
import { postsToCSV, postsToICS, postsToJSON, postsToMarkdown } from './export.ts';

function post(over: Partial<Post>): Post {
  return {
    id: 'x', source: 'linkedin', author: 'Asha Rao', summary: 'A short summary', text: 't', category: 'opportunity',
    priority: 4, deadline: null, deadlineVerb: 'Closes', seenAt: '2026-12-01T10:00:00Z', url: 'https://example.com/p',
    tags: [], media: [], classifier: null, error: null, ...over,
  };
}

test('csv quotes cells with commas, quotes and newlines', () => {
  const out = postsToCSV([post({ author: 'Rao, Asha', title: 'He said "hi"', summary: 'line1\nline2' })]);
  const [head, row] = out.trim().split('\n');
  assert.equal(head, 'id,source,author,title,category,priority,deadline,seenAt,url,tags');
  assert.ok(row.includes('"Rao, Asha"'));
  assert.ok(row.includes('He said ""hi""'));
});

test('json is a parseable array with the stable keys', () => {
  const rows = JSON.parse(postsToJSON([post({ id: 'a', location: 'Hyd' })]));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, 'a');
  assert.equal(rows[0].location, 'Hyd');
  assert.equal(rows[0].priority, 4);
});

test('markdown links the title and carries the key facts without raw brackets', () => {
  const out = postsToMarkdown([post({ title: 'Grant [draft] open', deadline: '2026-12-20T18:30:00Z', tags: ['open source'], location: 'Remote' })]);
  assert.match(out, /^- \[Grant draft open\]\(https:\/\/example\.com\/p\)/);
  assert.ok(out.includes('Asha Rao on LinkedIn'));
  assert.ok(out.includes('Closes 2026-12-20'));
  assert.ok(out.includes('#open-source'));
});

test('ics emits one event per post with a deadline and none for undated posts', () => {
  const out = postsToICS([
    post({ id: 'dated', deadline: '2026-12-20T18:30:00Z' }),
    post({ id: 'undated' }),
  ], new Date('2026-12-13T12:00:00Z'));
  assert.equal(out.match(/BEGIN:VEVENT/g)?.length, 1);
  assert.ok(out.includes('UID:dated@oppwire'));
  assert.ok(!out.includes('undated'));
  assert.ok(out.includes('DTSTART:20261220T183000Z'));
  assert.ok(out.includes('DTEND:20261220T193000Z'));
  assert.ok(out.includes('DTSTAMP:20261213T120000Z'));
  assert.ok(out.startsWith('BEGIN:VCALENDAR'));
  assert.ok(out.trimEnd().endsWith('END:VCALENDAR'));
  assert.ok(out.includes('\r\n'));
});

test('ics escapes commas, semicolons and newlines in text values', () => {
  const out = postsToICS([post({ title: 'Meet, greet; win', summary: 'line1\nline2', deadline: '2026-12-20T18:30:00Z' })], new Date());
  out.split('\r\n').forEach((l) => {
    if (l.startsWith('SUMMARY:')) assert.ok(l.includes('Meet\\, greet\\; win'));
    if (l.startsWith('DESCRIPTION:')) assert.ok(l.includes('line1\\nline2'));
  });
});

test('ics folds long lines at 75 octets with a leading space', () => {
  const long = postsToICS([post({ summary: 'x'.repeat(200), deadline: '2026-12-20T18:30:00Z' })], new Date());
  const lines = long.split('\r\n');
  const desc = lines.findIndex((l) => l.startsWith('DESCRIPTION:'));
  assert.ok(desc >= 0);
  assert.ok(new TextEncoder().encode(lines[desc]).length <= 75);
  assert.ok(lines[desc + 1].startsWith(' '));
});

test('markdown does not use em dashes', () => {
  assert.ok(!postsToMarkdown([post({})]).includes('\u2014'));
});
