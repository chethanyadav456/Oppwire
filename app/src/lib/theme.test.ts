import assert from 'node:assert/strict';
import { test } from 'node:test';

test('system preference follows the display until an explicit theme is saved', async (t) => {
  let change: () => void = () => assert.fail('no media change handler');
  const media = { matches: false, addEventListener: (name: string, handler: () => void) => {
    assert.equal(name, 'change');
    change = handler;
  } };
  const dataset: { theme?: string } = {};
  const stored = new Map<string, string>();
  for (const [key, value] of Object.entries({
    window: { matchMedia: () => media }, document: { documentElement: { dataset } },
    localStorage: { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => stored.set(k, v) },
  })) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key);
    t.after(() => { if (old) Object.defineProperty(globalThis, key, old); else Reflect.deleteProperty(globalThis, key); });
    Object.defineProperty(globalThis, key, { configurable: true, value });
  }
  const { initTheme, resolveTheme, setThemePref } = await import('./theme.ts');
  initTheme();
  assert.equal(dataset.theme, 'light');
  media.matches = true;
  change();
  assert.equal(dataset.theme, 'dark');
  setThemePref('light');
  change();
  assert.equal(dataset.theme, 'light');
  assert.equal(stored.get('oppwire.theme'), '"light"');
  assert.equal(resolveTheme('system'), 'dark');
  setThemePref('system');
  assert.equal(dataset.theme, 'dark');
});
