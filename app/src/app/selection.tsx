import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

interface Sel {
  selectedId: string | null;
  detailOpen: boolean;
  select: (id: string | null, open?: boolean) => void;
  closeDetail: () => void;
  /** Move the selection by `delta` through the ids the visible screen registered. */
  move: (delta: 1 | -1) => void;
  openSelected: () => void;
  registerIds: (ids: string[]) => void;
}

const Ctx = createContext<Sel | null>(null);
export const useSelection = (): Sel => {
  const s = useContext(Ctx);
  if (!s) throw new Error('useSelection outside SelectionProvider');
  return s;
};

/** Lets a screen declare the ordered post ids j/k should walk. */
export function useListIds(ids: string[]) {
  const { registerIds } = useSelection();
  const key = ids.join('|');
  useEffect(() => { registerIds(ids); return () => registerIds([]); }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
}

function focusRow(id: string | null) {
  if (!id) return;
  requestAnimationFrame(() => {
    // The selected row carries data-selected (PostCard, FeedTable, AgendaRow and CalendarCell set it).
    const el = document.querySelector<HTMLElement>('.content [data-selected="true"], .content [aria-selected="true"]');
    el?.focus({ preventScroll: true });
    el?.scrollIntoView({ block: 'nearest' });
  });
}

export function SelectionProvider({ children }: { children: ReactNode }) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const ids = useRef<string[]>([]);
  const cur = useRef<string | null>(null);
  cur.current = selectedId;

  const select = useCallback((id: string | null, open = false) => { setSelectedId(id); if (open) setDetailOpen(true); }, []);
  const closeDetail = useCallback(() => { setDetailOpen(false); focusRow(cur.current); }, []);
  const move = useCallback((delta: 1 | -1) => {
    const list = ids.current;
    if (!list.length) return;
    const i = cur.current ? list.indexOf(cur.current) : -1;
    const next = list[Math.max(0, Math.min(list.length - 1, i < 0 ? 0 : i + delta))];
    setSelectedId(next);
    focusRow(next);
  }, []);
  const openSelected = useCallback(() => { if (cur.current) setDetailOpen(true); }, []);
  const registerIds = useCallback((next: string[]) => {
    ids.current = next;
    if (cur.current && next.length && !next.includes(cur.current)) { setSelectedId(null); setDetailOpen(false); }
  }, []);

  const value = useMemo(() => ({ selectedId, detailOpen, select, closeDetail, move, openSelected, registerIds }), [selectedId, detailOpen, select, closeDetail, move, openSelected, registerIds]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
