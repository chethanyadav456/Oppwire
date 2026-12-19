import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getSetting, setSetting } from './settings.ts';

test('settings round-trip JSON and fall back when missing, invalid or unavailable', (t) => {
  const data = new Map<string, string>();
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  t.after(() => { if (previous) Object.defineProperty(globalThis, 'localStorage', previous); else Reflect.deleteProperty(globalThis, 'localStorage'); });
  const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => data.set(k, v) };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  assert.equal(getSetting('density', 'default'), 'default');
  setSetting('density', { compact: false });
  assert.deepEqual(getSetting('density', null), { compact: false });
  data.set('oppwire.density', '{');
  assert.equal(getSetting('density', 'default'), 'default');
  t.mock.method(storage, 'getItem', () => { throw new Error('unavailable'); });
  t.mock.method(storage, 'setItem', () => { throw new Error('unavailable'); });
  assert.equal(getSetting('density', 'default'), 'default');
  assert.doesNotThrow(() => setSetting('density', 'compact'));
});
