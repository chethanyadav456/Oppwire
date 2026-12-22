// Smoke check on the built page: run `npm run build` first.
import assert from 'node:assert/strict';
import { existsSync, globSync, readFileSync } from 'node:fs';
import { detectOs } from './src/content/os.mjs';

const html = readFileSync('dist/index.html', 'utf8');
const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
for (const [, id] of html.matchAll(/href="#([^"]+)"/g)) assert(ids.has(id), `broken anchor #${id}`);
for (const f of ['og.png', 'logo.svg', 'logo-light.svg', 'favicon.svg', 'sitemap.xml', 'robots.txt']) assert(existsSync(`dist/${f}`), `missing ${f}`);
assert(html.includes('/oppwire/releases/latest'), 'download link missing');
assert(!html.includes('<OWNER>') && !html.includes('undefined'), 'unfilled value in page');
assert(!html.includes(String.fromCharCode(0x2014)), 'em dash in copy');
assert.equal((html.match(/<h1/g) ?? []).length, 1, 'expected one h1');
// Every page: one h1, and every internal link and anchor points at something that was built.
const pages = globSync('**/index.html', { cwd: 'dist' });
assert(pages.length > 1, 'docs pages missing');
const rawBase = (process.env.BASE || '/').replace(/\/+$/, '');
const basePrefix = rawBase === '' || rawBase === '/' ? '' : (rawBase.startsWith('/') ? rawBase : `/${rawBase}`);
for (const page of pages) {
  const doc = readFileSync(`dist/${page}`, 'utf8');
  assert.equal((doc.match(/<h1/g) ?? []).length, 1, `${page}: expected one h1`);
  assert(!doc.includes(String.fromCharCode(0x2014)), `${page}: em dash`);
  // SEO metadata every page must carry.
  assert(/<meta name="description" content="[^"]{20,}"/.test(doc), `${page}: missing or thin meta description`);
  assert(/<link rel="canonical" href="https?:\/\/[^"]+"/.test(doc), `${page}: missing canonical link`);
  assert(/<meta property="og:site_name"/.test(doc), `${page}: missing og:site_name`);
  for (const [img] of doc.matchAll(/<img\s[^>]*?>/g)) {
    assert(/alt="[^"]*"/.test(img), `${page}: img without alt: ${img.slice(0, 80)}`);
  }
  for (const [, ld] of doc.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)) {
    const data = JSON.parse(ld);
    assert(data['@context'] === 'https://schema.org' && data['@type'], `${page}: malformed JSON-LD`);
  }
  for (const [, link] of doc.matchAll(/<a\s[^>]*?href="([^"]+)"/g)) {
    if (/^[a-z]+:/.test(link)) continue;
    const to = new URL(link, `http://x${basePrefix}/${page.replace(/index\.html$/, '')}`);
    let relPath = to.pathname;
    if (basePrefix) {
      if (relPath === basePrefix) relPath = '/';
      else if (relPath.startsWith(`${basePrefix}/`)) relPath = relPath.slice(basePrefix.length);
    }
    let file = `dist${relPath}`;
    if (file.endsWith('/')) file += 'index.html';
    assert(existsSync(file), `${page}: broken link ${link}`);
    if (to.hash) assert(readFileSync(file, 'utf8').includes(`id="${to.hash.slice(1)}"`), `${page}: broken anchor ${link}`);
  }
}
// The buttons must point at files the release actually uploads.
const workflow = readFileSync('../.github/workflows/release.yml', 'utf8');
const linked = new Set([...html.matchAll(/releases\/latest\/download\/Oppwire-([\w.-]+)/g)].map((m) => m[1]));
assert.equal(linked.size, 5, 'expected five installer links');
for (const name of linked) assert(workflow.includes(` ${name}`), `release does not upload Oppwire-${name}`);

assert.equal(detectOs('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'), 'mac');
assert.equal(detectOs('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5), null);
assert.equal(detectOs('Mozilla/5.0 (Windows NT 10.0; Win64; x64)'), 'windows');
assert.equal(detectOs('Mozilla/5.0 (X11; Linux x86_64)'), 'linux');
assert.equal(detectOs('Mozilla/5.0 (Linux; Android 15)'), null);
assert.equal(detectOs('Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X)'), null);
process.stdout.write('ok\n');
