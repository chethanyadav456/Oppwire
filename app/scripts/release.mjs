// Release helpers for the workflow:
//   node release.mjs check <tag>                    the tag must match every declared version
//   node release.mjs bump <version>                sets every declared version (X.Y.Z)
//   node release.mjs latest <version> <repo> <dir>  writes <dir>/latest.json from the .sig files in <dir>
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const VERSION_FILES = {
  'app/src-tauri/tauri.conf.json': /"version":\s*"([^"]+)"/,
  'app/src-tauri/Cargo.toml': /^version\s*=\s*"([^"]+)"/m,
  'app/package.json': /"version":\s*"([^"]+)"/,
  'backend/pyproject.toml': /^version\s*=\s*"([^"]+)"/m,
  'backend/oppwire/__init__.py': /^__version__\s*=\s*"([^"]+)"/m,
  'extension/package.json': /"version":\s*"([^"]+)"/,
  'extension/manifest.json': /"version":\s*"([^"]+)"/,
};

// The updater's platform names and the installed file each one updates from.
const UPDATES = {
  'darwin-aarch64': 'macos-arm64.app.tar.gz',
  'darwin-x86_64': 'macos-x64.app.tar.gz',
  'windows-x86_64': 'windows-x64-setup.exe',
  'linux-x86_64': 'x86_64.AppImage',
};

export function checkVersions(tag, root) {
  const version = tag.replace(/^v/, '');
  const wrong = Object.entries(VERSION_FILES)
    .map(([file, pattern]) => [file, readFileSync(join(root, file), 'utf8').match(pattern)?.[1]])
    .filter(([, found]) => found !== version);
  if (wrong.length) throw new Error(`Tag ${tag} does not match: ${wrong.map(([f, v]) => `${f} says ${v}`).join(', ')}`);
  return version;
}

export function bumpVersions(version, root) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`Not a version like 1.2.3: ${version}`);
  for (const [file, pattern] of Object.entries(VERSION_FILES)) {
    const path = join(root, file);
    writeFileSync(path, readFileSync(path, 'utf8').replace(pattern, (m, old) => m.replace(old, version)));
  }
}

export function latestJson(version, repo, dir, now) {
  const platforms = {/* empty */};
  for (const [platform, suffix] of Object.entries(UPDATES)) {
    const name = `Oppwire-${version}-${suffix}`;
    if (!existsSync(join(dir, name)) || !existsSync(join(dir, `${name}.sig`))) throw new Error(`No signed update for ${platform}: ${name}`);
    platforms[platform] = {
      signature: readFileSync(join(dir, `${name}.sig`), 'utf8').trim(),
      url: `https://github.com/${repo}/releases/download/v${version}/${name}`,
    };
  }
  return { version, pub_date: now.toISOString(), platforms };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, ...args] = process.argv.slice(2);
  if (command === 'check') {
    console.log(checkVersions(args[0], fileURLToPath(new URL('../../', import.meta.url))));
  } else if (command === 'bump') {
    bumpVersions(args[0], fileURLToPath(new URL('../../', import.meta.url)));
  } else if (command === 'latest') {
    const [version, repo, dir] = args;
    writeFileSync(join(dir, 'latest.json'), JSON.stringify(latestJson(version, repo, dir, new Date()), null, 2));
  } else {
    console.error('usage: release.mjs check <tag> | bump <version> | latest <version> <repo> <dir>');
    process.exit(2);
  }
}
