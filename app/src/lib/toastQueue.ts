// Toast stack cap and auto-dismiss timers, independent of React.

export type TimerHandle = unknown;

export interface ToastQueueTimers {
  setTimeout: (callback: () => void, ms: number) => TimerHandle;
  clearTimeout: (handle: TimerHandle) => void;
  now: () => number;
}

export interface ToastQueueItem {
  id: number;
  undo?: () => void;
}

export interface ToastQueueOptions<T extends ToastQueueItem> {
  maxVisible?: number;
  defaultDurationMs?: number;
  undoDurationMs?: number;
  timers?: Partial<ToastQueueTimers>;
  onChange?: (toasts: T[]) => void;
}

const DEFAULT_MAX_VISIBLE = 3;
const DEFAULT_DURATION_MS = 5000;
const UNDO_DURATION_MS = 8000;

const REAL_TIMERS: ToastQueueTimers = {
  setTimeout: (callback, ms) => setTimeout(callback, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  now: () => Date.now(),
};

interface Entry<T> {
  toast: T;
  remainingMs: number;
  startedAt: number;
  timer: TimerHandle | undefined;
  hovered: boolean;
  focused: boolean;
}

export class ToastQueue<T extends ToastQueueItem = ToastQueueItem> {
  private readonly timers: ToastQueueTimers;
  private readonly maxVisible: number;
  private readonly defaultDurationMs: number;
  private readonly undoDurationMs: number;
  private readonly onChange: ((toasts: T[]) => void) | undefined;
  private entries: Entry<T>[] = [];

  constructor(options: ToastQueueOptions<T> = {}) {
    this.timers = { ...REAL_TIMERS, ...options.timers };
    this.maxVisible = options.maxVisible ?? DEFAULT_MAX_VISIBLE;
    this.defaultDurationMs = options.defaultDurationMs ?? DEFAULT_DURATION_MS;
    this.undoDurationMs = options.undoDurationMs ?? UNDO_DURATION_MS;
    this.onChange = options.onChange;
  }

  get toasts(): T[] {
    return this.entries.map((entry) => entry.toast);
  }

  push(toast: T): void {
    // Keep the stack capped, clearing the evicted toast's timer so it cannot fire later.
    while (this.entries.length >= this.maxVisible) {
      const evicted = this.entries.shift();
      if (!evicted) break;
      this.clearTimer(evicted);
    }
    const entry: Entry<T> = {
      toast,
      remainingMs: toast.undo ? this.undoDurationMs : this.defaultDurationMs,
      startedAt: 0,
      timer: undefined,
      hovered: false,
      focused: false,
    };
    this.entries.push(entry);
    this.schedule(entry);
    this.emit();
  }

  dismiss(id: number): void {
    const index = this.entries.findIndex((entry) => entry.toast.id === id);
    if (index === -1) return;
    const [entry] = this.entries.splice(index, 1);
    this.clearTimer(entry);
    this.emit();
  }

  setHovered(id: number, hovered: boolean): void {
    this.updatePaused(id, (entry) => { entry.hovered = hovered; });
  }

  setFocused(id: number, focused: boolean): void {
    this.updatePaused(id, (entry) => { entry.focused = focused; });
  }

  dispose(): void {
    for (const entry of this.entries) this.clearTimer(entry);
    this.entries = [];
  }

  private updatePaused(id: number, apply: (entry: Entry<T>) => void): void {
    const entry = this.entries.find((candidate) => candidate.toast.id === id);
    if (!entry) return;
    const wasPaused = entry.hovered || entry.focused;
    apply(entry);
    const isPaused = entry.hovered || entry.focused;
    if (!wasPaused && isPaused) this.pause(entry);
    else if (wasPaused && !isPaused) this.resume(entry);
  }

  private pause(entry: Entry<T>): void {
    if (entry.timer === undefined) return;
    const elapsed = Math.max(0, this.timers.now() - entry.startedAt);
    entry.remainingMs = Math.max(0, entry.remainingMs - elapsed);
    this.clearTimer(entry);
  }

  private resume(entry: Entry<T>): void {
    if (entry.hovered || entry.focused || entry.timer !== undefined) return;
    this.schedule(entry);
  }

  private schedule(entry: Entry<T>): void {
    if (entry.hovered || entry.focused || entry.timer !== undefined) return;
    entry.startedAt = this.timers.now();
    entry.timer = this.timers.setTimeout(() => {
      if (entry.timer === undefined) return; // timer was cleared before firing
      entry.timer = undefined;
      this.expire(entry);
    }, entry.remainingMs);
  }

  private clearTimer(entry: Entry<T>): void {
    if (entry.timer === undefined) return;
    this.timers.clearTimeout(entry.timer);
    entry.timer = undefined;
  }

  private expire(entry: Entry<T>): void {
    const index = this.entries.indexOf(entry);
    if (index === -1) return;
    this.entries.splice(index, 1);
    this.emit();
  }

  private emit(): void {
    this.onChange?.(this.toasts);
  }
}

/** Focus moving within the same toast (for example to its Undo button) must not resume the timer. */
export function shouldResumeOnBlur(
  currentTarget: { contains(node: Node | null): boolean } | null,
  relatedTarget: EventTarget | null,
): boolean {
  if (!relatedTarget) return true;
  return !currentTarget || !currentTarget.contains(relatedTarget as Node);
}
