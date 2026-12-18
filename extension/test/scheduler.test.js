import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { installChrome } from './helpers.js';

const data = installChrome();
const { setSettings } = await import('../lib/settings.js');
const sched = await import('../background/scheduler.js');

let opened, removed, alarms, nextTab;
beforeEach(async () => {
  for (const k of Object.keys(data)) delete data[k];
  opened = []; removed = []; alarms = new Map(); nextTab = 100;
  Object.assign(globalThis.chrome, {
    windows: {
      create: async ({ url }) => { opened.push(url); return { id: 7, tabs: [{ id: ++nextTab }] }; },
      remove: async (id) => removed.push(['window', id]),
    },
    tabs: { create: async ({ url }) => { opened.push(url); return { id: ++nextTab }; }, remove: async (id) => removed.push(['tab', id]) },
    alarms: {
      get: async (n) => alarms.get(n),
      create: async (n, o) => alarms.set(n, { name: n, ...o }),
      clear: async (n) => alarms.delete(n),
    },
  });
  await setSettings({ auto: { enabled: true, sites: { x: { enabled: true, target: 2 }, youtube: { enabled: true, target: 9 } } } });
});

test('refuses to start when Auto-Scroll is off or nothing is selected', async () => {
  await setSettings({ auto: { enabled: false } });
  assert.equal((await sched.startRun()).ok, false);
});

test('runs enabled platforms one after another in one window and records results', async () => {
  assert.equal((await sched.startRun()).ok, true);
  assert.deepEqual(opened, ['https://x.com/home']);
  assert.equal((await sched.startRun()).ok, false, 'no second run while one is active');

  assert.deepEqual(await sched.hello(999), { active: false }, 'other tabs are never driven');
  assert.deepEqual(await sched.hello(101), { active: true, target: 2, speed: 'normal', collected: 0 });
  assert.equal(await sched.addCollected(101, 2), 2);

  await sched.finishSite(101, 'target reached', 2);
  assert.deepEqual(opened.at(-1), 'https://www.youtube.com/');
  assert.deepEqual(removed, [['tab', 101]]);

  await sched.finishSite(102, 'logged out', 0);
  const run = await sched.getRun();
  assert.equal(run.state, 'done');
  assert.deepEqual(run.results.x, { collected: 2, status: 'done', reason: 'target reached' });
  assert.deepEqual(run.results.youtube, { collected: 0, status: 'stopped', reason: 'logged out' });
  assert.deepEqual(removed.at(-1), ['window', 7]);
});

test('stopRun ends the run, closes the window and records why', async () => {
  await sched.startRun();
  await sched.stopRun();
  const run = await sched.getRun();
  assert.equal(run.state, 'stopped');
  assert.equal(run.reason, 'stopped by user');
  assert.deepEqual(removed.at(-1), ['window', 7]);
});

test('the periodic alarm follows the settings and is not reset by unrelated changes', async () => {
  await setSettings({ auto: { everyHours: 6 } });
  await sched.syncAlarms();
  assert.equal(alarms.get(sched.RUN_ALARM).periodInMinutes, 360);
  alarms.get(sched.RUN_ALARM).marker = 1;
  await sched.syncAlarms();
  assert.equal(alarms.get(sched.RUN_ALARM).marker, 1);
  await setSettings({ auto: { everyHours: 0 } });
  await sched.syncAlarms();
  assert.equal(alarms.has(sched.RUN_ALARM), false);
});

test('a "running" state left over from a previous browser session is cleared on start', async () => {
  await sched.startRun();
  await sched.onBrowserStart();
  assert.equal((await sched.getRun()).state, 'stopped');
});

test('the run is stored as running before its window opens, so an early first tab still says hello', async () => {
  let stateWhenOpened;
  chrome.windows.create = async ({ url }) => {
    stateWhenOpened = (await sched.getRun())?.state;
    opened.push(url);
    return { id: 7, tabs: [{ id: ++nextTab }] };
  };
  await sched.startRun();
  assert.equal(stateWhenOpened, 'running');
  assert.equal((await sched.hello(101)).active, true);
});

test('a tab closed by the user moves on, and closing the window stops the run', async () => {
  await sched.startRun();
  await sched.onTabRemoved(999, { isWindowClosing: false });
  assert.deepEqual(opened, ['https://x.com/home'], 'a tab outside the run changes nothing');
  await sched.onTabRemoved(101, { isWindowClosing: false });
  assert.equal(opened.at(-1), 'https://www.youtube.com/');
  assert.equal((await sched.getRun()).results.x.reason, 'tab closed');
  await sched.onTabRemoved(102, { isWindowClosing: true });
  const run = await sched.getRun();
  assert.equal(run.state, 'stopped');
  assert.equal(run.reason, 'window closed');
});

test('a window closed between sites stops the run instead of failing every queued site', async () => {
  await setSettings({ auto: { sites: { instagram: { enabled: true, target: 3 } } } });
  await sched.startRun();
  let tries = 0;
  chrome.tabs.create = async () => { tries++; throw new Error('No window with id: 7.'); };
  chrome.windows.get = async () => { throw new Error('No window with id: 7.'); };
  await sched.finishSite(101, 'target reached', 2);
  const run = await sched.getRun();
  assert.equal(tries, 1, 'the dead window is not tried again for the remaining sites');
  assert.equal(run.state, 'stopped');
  assert.equal(run.reason, 'window closed');
  assert.deepEqual(opened, ['https://www.instagram.com/']);
  assert.match(run.results.x.reason, /could not open tab/);
  assert.deepEqual(run.results.youtube, { collected: 0, status: 'stopped', reason: 'window closed' });
  assert.equal(alarms.has(sched.TIMEOUT_ALARM), false);
});
