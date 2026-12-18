import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { bumpVersions, checkVersions, latestJson } from './release.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const assets = ['macos-arm64.app.tar.gz', 'macos-x64.app.tar.gz', 'windows-x64-setup.exe', 'x86_64.AppImage'];
const dirWith = (names) => {
  const dir = mkdtempSync(join(tmpdir(), 'rel-'));
  for (const n of names) { writeFileSync(join(dir, `Oppwire-1.2.3-${n}`), 'x'); writeFileSync(join(dir, `Oppwire-1.2.3-${n}.sig`), `sig-of-${n}\n`); }
  return dir;
};

const current = JSON.parse(readFileSync(join(root, 'app/package.json'), 'utf8')).version;
test('a tag that matches every declared version passes', () => assert.equal(checkVersions(`v${current}`, root), current));
test('a tag that does not match names the files', () => assert.throws(() => checkVersions('v9.9.9', root), /tauri\.conf\.json/));

test('latest.json covers the four platforms with signatures and release urls', () => {
  const j = latestJson('1.2.3', 'o/r', dirWith(assets), new Date('2027-01-02T03:04:05Z'));
  assert.equal(j.version, '1.2.3');
  assert.equal(j.pub_date, '2027-01-02T03:04:05.000Z');
  assert.deepEqual(Object.keys(j.platforms).sort(), ['darwin-aarch64', 'darwin-x86_64', 'linux-x86_64', 'windows-x86_64']);
  assert.deepEqual(j.platforms['windows-x86_64'], {
    signature: 'sig-of-windows-x64-setup.exe', url: 'https://github.com/o/r/releases/download/v1.2.3/Oppwire-1.2.3-windows-x64-setup.exe',
  });
});

test('a missing platform is an error, not a partial file', () => {
  assert.throws(() => latestJson('1.2.3', 'o/r', dirWith(assets.slice(1)), new Date()), /darwin-aarch64/);
});

test('bump sets every declared version so the check passes', () => {
  const copy = mkdtempSync(join(tmpdir(), 'bump-'));
  for (const f of ['app/src-tauri/tauri.conf.json', 'app/src-tauri/Cargo.toml', 'app/package.json', 'backend/pyproject.toml', 'backend/oppwire/__init__.py', 'extension/package.json', 'extension/manifest.json']) {
    mkdirSync(join(copy, f, '..'), { recursive: true });
    cpSync(join(root, f), join(copy, f));
  }
  bumpVersions('9.8.7', copy);
  assert.equal(checkVersions('v9.8.7', copy), '9.8.7');
  assert.throws(() => bumpVersions('v1', copy), /Not a version/);
});
