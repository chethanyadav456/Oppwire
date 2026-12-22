// detectBlock against small per-site fixtures: logged-in pages must pass, login walls and captchas must stop the run.
// A site redesign that breaks a marker is fixed by updating the fixture here plus the selector in content/autoscroll.js.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { detectBlock } from '../content/autoscroll.js';
import { loadFixture } from './helpers.js';

const homeUrl = { x: 'https://x.com/home', instagram: 'https://www.instagram.com/', linkedin: 'https://www.linkedin.com/feed/', youtube: 'https://www.youtube.com/' };

// file: the fixture under test/fixtures/<site>/, url: where the tab pretends to be, expect: the stop reason or null
const cases = [
  // logged-in pages never stop the run
  { site: 'x', file: 'home.html', url: homeUrl.x, expect: null },
  { site: 'x', file: 'timeline.html', url: 'https://x.com/someone', expect: null },
  { site: 'instagram', file: 'feed.html', url: homeUrl.instagram, expect: null },
  { site: 'linkedin', file: 'feed.html', url: homeUrl.linkedin, expect: null },
  { site: 'youtube', file: 'home.html', url: homeUrl.youtube, expect: null },
  // login walls are caught by their DOM markers even on a normal-looking URL
  { site: 'x', file: 'login-wall.html', url: homeUrl.x, expect: 'logged out' },
  { site: 'instagram', file: 'login-wall.html', url: homeUrl.instagram, expect: 'logged out' },
  { site: 'linkedin', file: 'login-wall.html', url: homeUrl.linkedin, expect: 'logged out' },
  // youtube is exempt from DOM login detection: signed-out browsing is normal there
  { site: 'youtube', file: 'login-wall.html', url: homeUrl.youtube, expect: null },
  // login URLs stop the run regardless of what the page contains
  { site: 'x', file: 'home.html', url: 'https://x.com/i/flow/login', expect: 'logged out' },
  { site: 'instagram', file: 'feed.html', url: 'https://www.instagram.com/accounts/login/', expect: 'logged out' },
  { site: 'linkedin', file: 'feed.html', url: 'https://www.linkedin.com/uas/login?x=1', expect: 'logged out' },
  { site: 'linkedin', file: 'feed.html', url: 'https://www.linkedin.com/authwall', expect: 'logged out' },
  { site: 'youtube', file: 'home.html', url: 'https://accounts.google.com/signin', expect: 'logged out' },
  // captchas, in the DOM or in the URL
  { site: 'x', file: 'captcha.html', url: homeUrl.x, expect: 'captcha or challenge detected' },
  { site: 'x', file: 'home.html', url: 'https://x.com/account/captcha?x=1', expect: 'captcha or challenge detected' },
  { site: 'linkedin', file: 'feed.html', url: 'https://www.linkedin.com/checkpoint/challenge/abc', expect: 'captcha or challenge detected' },
  { site: 'youtube', file: 'home.html', url: 'https://www.youtube.com/sorry/index', expect: 'captcha or challenge detected' },
];

for (const c of cases) {
  test(`${c.site} ${c.file} at ${c.url} -> ${c.expect}`, () => {
    const doc = loadFixture(c.site, c.file, c.url);
    assert.equal(detectBlock(c.site, doc.defaultView.location ?? new URL(c.url), doc) ?? null, c.expect);
  });
}
