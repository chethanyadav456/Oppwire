import type { Post } from '../data/types';

const SOURCE_NAMES: Record<Post['source'], string> = { linkedin: 'LinkedIn', x: 'X', instagram: 'Instagram', youtube: 'YouTube' };

const titleOf = (p: Post): string => p.title ?? p.summary;

const csvCell = (v: string): string => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

export function postsToCSV(posts: Post[]): string {
  const head = 'id,source,author,title,category,priority,deadline,seenAt,url,tags';
  const rows = posts.map((p) => [
    p.id, p.source, p.author, titleOf(p), p.category, `P${p.priority}`, p.deadline ?? '', p.seenAt, p.url ?? '', p.tags.join(' '),
  ].map(csvCell).join(','));
  return [head, ...rows].join('\n') + '\n';
}

export function postsToJSON(posts: Post[]): string {
  const rows = posts.map((p) => ({
    id: p.id, source: p.source, author: p.author, title: titleOf(p), category: p.category, priority: p.priority,
    deadline: p.deadline, location: p.location ?? null, seenAt: p.seenAt, url: p.url, tags: p.tags, summary: p.summary,
  }));
  return JSON.stringify(rows, null, 2) + '\n';
}

export function postsToMarkdown(posts: Post[]): string {
  const lines = posts.map((p) => {
    const title = titleOf(p).replace(/[[\]]/g, '');
    const head = p.url ? `[${title}](${p.url})` : title;
    const bits = [`${p.author} on ${SOURCE_NAMES[p.source]}`, `P${p.priority}`, p.category];
    if (p.deadline) bits.push(`${p.deadlineVerb} ${p.deadline.slice(0, 10)}`);
    if (p.location) bits.push(p.location);
    const tags = p.tags.length ? ` ${p.tags.map((t) => `#${t.replace(/\s+/g, '-')}`).join(' ')}` : '';
    return `- ${head} (${bits.join(', ')})${tags}`;
  });
  return lines.join('\n') + '\n';
}

const pad = (n: number) => String(n).padStart(2, '0');
const icsDate = (iso: string): string => {
  const d = new Date(iso);
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
};
const icsEscape = (s: string): string => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** Folds content lines at 75 octets, as RFC 5545 wants: continuation lines open with a space. */
function fold(line: string): string[] {
  const out: string[] = [];
  let rest = line;
  while (new TextEncoder().encode(rest).length > 75) {
    let cut = 75;
    while (new TextEncoder().encode(rest.slice(0, cut)).length > 75) cut--;
    out.push(rest.slice(0, cut));
    rest = ' ' + rest.slice(cut);
  }
  out.push(rest);
  return out;
}

/** iCalendar with one event per deadline, ending an hour after it starts. */
export function postsToICS(posts: Post[], now = new Date()): string {
  const dated = posts.filter((p) => p.deadline);
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Oppwire//Oppwire//EN', 'CALSCALE:GREGORIAN'];
  for (const p of dated) {
    const end = new Date(Date.parse(p.deadline!) + 3_600_000);
    const desc = [p.summary, p.url ?? ''].filter(Boolean).join('\n');
    lines.push(
      'BEGIN:VEVENT',
      ...fold(`UID:${p.id}@oppwire`),
      ...fold(`DTSTAMP:${icsDate(now.toISOString())}`),
      ...fold(`DTSTART:${icsDate(p.deadline!)}`),
      ...fold(`DTEND:${icsDate(end.toISOString())}`),
      ...fold(`SUMMARY:${icsEscape(`${p.deadlineVerb}: ${titleOf(p)}`)}`),
      ...fold(`DESCRIPTION:${icsEscape(desc)}`),
      ...(p.url ? fold(`URL:${p.url}`) : []),
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}

/** Saves text as a file through the browser's download path. Returns false where downloads are unsupported. */
export function downloadText(filename: string, text: string, mime: string): boolean {
  try {
    const url = URL.createObjectURL(new Blob([text], { type: mime }));
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return true;
  } catch {
    return false;
  }
}
