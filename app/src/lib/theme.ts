import { useSyncExternalStore } from 'react';
import { getSetting, setSetting } from './settings.ts';

export type ThemePref = 'dark' | 'light' | 'system';
export type Theme = 'dark' | 'light';

const media = window.matchMedia('(prefers-color-scheme: dark)');
const listeners = new Set<() => void>();
let pref: ThemePref = getSetting<ThemePref>('theme', 'system');

export const resolveTheme = (p: ThemePref): Theme => (p === 'system' ? (media.matches ? 'dark' : 'light') : p);

function apply() {
  document.documentElement.dataset.theme = resolveTheme(pref);
  listeners.forEach((l) => l());
}

export function setThemePref(next: ThemePref) {
  pref = next;
  setSetting('theme', next);
  apply();
}

/** Call once at startup, before first render, so there is no flash of the wrong theme. */
export function initTheme() {
  apply();
  media.addEventListener('change', () => { if (pref === 'system') apply(); });
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

export function useTheme(): { pref: ThemePref; theme: Theme; setPref: (p: ThemePref) => void } {
  const getPref = () => pref;
  const getTheme = () => resolveTheme(pref);
  const p = useSyncExternalStore(subscribe, getPref, getPref);
  const t = useSyncExternalStore(subscribe, getTheme, getTheme);
  return { pref: p, theme: t, setPref: setThemePref };
}
