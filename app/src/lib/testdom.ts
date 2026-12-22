/** Rendering and event helpers for the behavioral tests. Import testdom-setup first. */
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';

export interface Rendered {
  container: HTMLElement;
  unmount: () => void;
}

export function render(node: ReactNode): Rendered {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root: Root = createRoot(container);
  act(() => root.render(node));
  return {
    container,
    unmount: () => { act(() => root.unmount()); container.remove(); },
  };
}

/** Flushes effects and state updates that microtasks and zero-delay timers schedule. */
export async function flush(rounds = 4) {
  for (let i = 0; i < rounds; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}

export function keydown(target: EventTarget, init: KeyboardEventInit) {
  act(() => { target.dispatchEvent(new window.KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })); });
}

export function click(el: Element) {
  act(() => { el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true })); });
}

export function input(el: HTMLInputElement, value: string) {
  act(() => {
    // React's value tracking ignores events for values it already knows; the prototype setter bypasses the tracker
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
    setter.call(el, value);
    el.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
}
