import { useState, type KeyboardEvent } from 'react';

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

/** Controlled when `value` is given, otherwise keeps its own state (same contract as the reference bundle). */
export function useControlled<T>(value: T | undefined, initial: T): [T, (v: T) => void] {
  const [state, set] = useState<T>(initial);
  return [value !== undefined ? value : state, set];
}

/** Arrow/Home/End roving selection for custom `[role="radiogroup"]` containers (e.g. ProviderCard grids). */
export function handleRadioGroupKeyDown(e: KeyboardEvent<HTMLElement>) {
  const radios = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]:not([disabled])')];
  if (!radios.length) return;
  const idx = radios.indexOf(e.target as HTMLElement);
  if (idx < 0) return;
  let next = -1;
  if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (idx + 1) % radios.length;
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (idx - 1 + radios.length) % radios.length;
  else if (e.key === 'Home') next = 0;
  else if (e.key === 'End') next = radios.length - 1;
  if (next < 0) return;
  e.preventDefault();
  radios[next].focus();
  radios[next].click();
}
