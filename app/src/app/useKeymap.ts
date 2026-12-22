import { useEffect, useRef } from 'react';

export interface Keymap {
  move: (d: 1 | -1) => void;
  open: () => void;
  escape: () => boolean; // return true if it consumed the key
  save: () => void;
  dismiss: () => void;
  done: () => void;
  openOriginal: () => void;
  palette: () => void;
  goto: (to: 'today' | 'feed' | 'calendar' | 'saved') => void;
  toggleSidebar: () => void;
  help: () => void;
}

const typing = (t: EventTarget | null) => {
  const el = t as HTMLElement | null;
  return !!el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));
};

/** One keymap for the whole app. Inactive while focus is in a text field; ⌘K and Esc still work there. */
export function useKeymap(map: Keymap, enabled = true) {
  const ref = useRef(map);
  ref.current = map;
  const pendingG = useRef(0);

  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      const m = ref.current;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); m.palette(); return; }
      if ((e.metaKey || e.ctrlKey) && e.key === '\\') { e.preventDefault(); m.toggleSidebar(); return; }
      if (e.key === 'Escape') { if (m.escape()) e.preventDefault(); return; }
      if (e.metaKey || e.ctrlKey || e.altKey || typing(e.target) || document.querySelector('[aria-modal="true"]')) return;

      if (pendingG.current && Date.now() - pendingG.current < 1000) {
        pendingG.current = 0;
        const to = ({ t: 'today', f: 'feed', c: 'calendar', s: 'saved' } as const)[e.key as 't' | 'f' | 'c' | 's'];
        if (to) { e.preventDefault(); m.goto(to); return; }
      }
      switch (e.key) {
        case 'j': m.move(1); break;
        case 'k': m.move(-1); break;
        case 'Enter': {
          // Enter on a focused interactive control or row must keep its own meaning.
          if ((e.target as HTMLElement).closest('button, a, [role="option"], [role="tab"], [role="button"], [role="gridcell"], [role="menuitem"], summary')) return;
          m.open(); break;
        }
        case 's': m.save(); break;
        case 'd': m.dismiss(); break;
        case 'e': m.done(); break;
        case 'o': m.openOriginal(); break;
        case 'g': pendingG.current = Date.now(); return;
        case '?': m.help(); break;
        default: return;
      }
      e.preventDefault();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [enabled]);
}
