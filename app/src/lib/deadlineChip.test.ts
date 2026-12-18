import assert from 'node:assert/strict';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer, type ViteDevServer } from 'vite';
import type { DeadlineChipProps } from '../ui/types.ts';
import { until } from './time.ts';

const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

describe('DeadlineChip', () => {
  let vite: ViteDevServer;
  let DeadlineChip: React.ComponentType<DeadlineChipProps>;

  before(async () => {
    vite = await createServer({
      root: APP_DIR,
      logLevel: 'silent',
      server: { middlewareMode: true },
      appType: 'custom',
    });
    ({ DeadlineChip } = await vite.ssrLoadModule('/src/ui/DeadlineChip.tsx'));
  });

  after(async () => {
    await vite?.close();
  });

  const render = (props: DeadlineChipProps) => renderToStaticMarkup(React.createElement(DeadlineChip, props));

  test('renders remaining minutes with error tone for deadlines under 1 hour', () => {
    const now = Date.parse('2026-12-12T12:00:00Z');
    const left = until('2026-12-12T12:30:00Z', now)!;
    const closes = render({ ...left, verb: 'Closes' });
    assert.match(closes, /ow-deadline--error/);
    assert.match(closes, /Closes in/);
    assert.match(closes, />30m</);

    const starts = render({ ...left, verb: 'Starts' });
    assert.match(starts, /ow-deadline--error/);
    assert.match(starts, /Starts in/);
    assert.match(starts, />30m</);
  });

  test('renders <1h with error tone when daysLeft and hoursLeft are 0 without minutesLeft', () => {
    const html = render({ daysLeft: 0, hoursLeft: 0 });
    assert.match(html, /ow-deadline--error/);
    assert.match(html, /Closes in/);
    assert.match(html, />&lt;1h</);
  });

  test('renders past deadlines as Closed or Started', () => {
    const now = Date.parse('2026-12-12T12:00:00Z');
    const left = until('2026-12-12T11:59:00Z', now)!;
    const closed = render({ ...left, verb: 'Closes' });
    assert.match(closed, /ow-deadline--past/);
    assert.match(closed, /Closed/);

    const started = render({ ...left, verb: 'Starts' });
    assert.match(started, /ow-deadline--past/);
    assert.match(started, /Started/);
  });

  test('renders hours and days tones as expected', () => {
    const hours = render({ daysLeft: 0, hoursLeft: 5 });
    assert.match(hours, /ow-deadline--error/);
    assert.match(hours, />5h</);

    const threeDays = render({ daysLeft: 3 });
    assert.match(threeDays, /ow-deadline--error/);
    assert.match(threeDays, />3 days</);

    const sixDays = render({ daysLeft: 6 });
    assert.match(sixDays, /ow-deadline--warn/);
    assert.match(sixDays, />6 days</);

    const fourteenDays = render({ daysLeft: 14 });
    assert.match(fourteenDays, /ow-deadline--neutral/);
    assert.match(fourteenDays, />14 days</);
  });
});
