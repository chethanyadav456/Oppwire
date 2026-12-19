import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shouldResumeOnBlur, ToastQueue, type ToastQueueTimers } from './toastQueue.ts';

interface FakeToast {
  id: number;
  undo?: () => void;
}

class FakeTimers implements ToastQueueTimers {
  time = 0;
  nextId = 1;
  pending = new Map<number, { at: number; callback: () => void }>();
  cleared: number[] = [];
  fired: number[] = [];

  now(): number {
    return this.time;
  }

  setTimeout(callback: () => void, ms: number): number {
    const id = this.nextId++;
    this.pending.set(id, { at: this.time + ms, callback });
    return id;
  }

  clearTimeout(handle: unknown): void {
    if (this.pending.delete(handle as number)) this.cleared.push(handle as number);
  }

  get pendingCount(): number {
    return this.pending.size;
  }

  advance(ms: number): void {
    const target = this.time + ms;
    for (;;) {
      let next: [number, { at: number; callback: () => void }] | undefined;
      for (const entry of this.pending) {
        if (entry[1].at > target) continue;
        if (!next || entry[1].at < next[1].at || (entry[1].at === next[1].at && entry[0] < next[0])) next = entry;
      }
      if (!next) break;
      const [id, timer] = next;
      this.pending.delete(id);
      this.time = timer.at;
      this.fired.push(id);
      timer.callback();
    }
    this.time = target;
  }
}

function createQueue(options: { defaultDurationMs?: number; undoDurationMs?: number } = {}) {
  const timers = new FakeTimers();
  const changes: number[][] = [];
  const queue = new ToastQueue<FakeToast>({
    ...options,
    timers: {
      setTimeout: timers.setTimeout.bind(timers),
      clearTimeout: timers.clearTimeout.bind(timers),
      now: timers.now.bind(timers),
    },
    onChange: (toasts) => changes.push(toasts.map((toast) => toast.id)),
  });
  return { timers, changes, queue };
}

test('a fourth toast evicts the oldest and clears its pending timer', () => {
  const { timers, queue } = createQueue();
  queue.push({ id: 1 });
  queue.push({ id: 2, undo: () => {/* empty */} });
  queue.push({ id: 3, undo: () => {/* empty */} });
  assert.equal(timers.pendingCount, 3);

  queue.push({ id: 4, undo: () => {/* empty */} });
  assert.deepEqual(queue.toasts.map((toast) => toast.id), [2, 3, 4]);
  assert.equal(timers.pendingCount, 3, 'evicted toast timer must be cleared');
  assert.deepEqual(timers.cleared, [1]);

  timers.advance(5000); // the evicted toast would have been due here; the survivors are due at 8000
  assert.deepEqual(queue.toasts.map((toast) => toast.id), [2, 3, 4]);
  assert.deepEqual(timers.fired, []);

  timers.advance(3000);
  assert.deepEqual(queue.toasts, []);
  assert.deepEqual(timers.fired, [2, 3, 4]);
});

test('hover pauses the timer and mouse leave resumes the remaining duration', () => {
  const { timers, queue } = createQueue();
  queue.push({ id: 1 });
  timers.advance(1000);

  queue.setHovered(1, true);
  assert.equal(timers.pendingCount, 0);
  timers.advance(10_000);
  assert.deepEqual(queue.toasts.map((toast) => toast.id), [1]);

  queue.setHovered(1, false);
  assert.equal(timers.pendingCount, 1);
  timers.advance(3999);
  assert.deepEqual(queue.toasts.map((toast) => toast.id), [1]);
  timers.advance(1);
  assert.deepEqual(queue.toasts, []);
});

test('focus pauses the timer and blur resumes the remaining duration', () => {
  const { timers, queue } = createQueue();
  queue.push({ id: 1 });
  timers.advance(2000);

  queue.setFocused(1, true);
  assert.equal(timers.pendingCount, 0);
  timers.advance(10_000);
  assert.deepEqual(queue.toasts.map((toast) => toast.id), [1]);

  queue.setFocused(1, false);
  timers.advance(2999);
  assert.deepEqual(queue.toasts.map((toast) => toast.id), [1]);
  timers.advance(1);
  assert.deepEqual(queue.toasts, []);
});

test('manual dismiss clears the pending timer', () => {
  const { timers, changes, queue } = createQueue();
  queue.push({ id: 1 });
  queue.push({ id: 2 });
  queue.dismiss(1);
  assert.equal(timers.pendingCount, 1);
  assert.deepEqual(timers.cleared, [1]);
  assert.deepEqual(queue.toasts.map((toast) => toast.id), [2]);

  const emitted = changes.length;
  timers.advance(5000);
  assert.deepEqual(timers.fired, [2]);
  assert.equal(changes.length, emitted + 1);
  assert.deepEqual(changes.at(-1), []);

  queue.dismiss(999); // already gone: no-op, no extra callback
  timers.advance(10_000);
  assert.equal(changes.length, emitted + 1);
});

test('stays paused while focused and unhovered until blur', () => {
  const { timers, queue } = createQueue();
  queue.push({ id: 1 });
  timers.advance(1000);
  queue.setFocused(1, true);
  timers.advance(5000);
  assert.equal(timers.pendingCount, 0);
  assert.deepEqual(queue.toasts.map((toast) => toast.id), [1]);

  queue.setFocused(1, false);
  timers.advance(3999);
  assert.deepEqual(queue.toasts.map((toast) => toast.id), [1]);
  timers.advance(1);
  assert.deepEqual(queue.toasts, []);
});

test('stays paused while hovered and blurred until mouse leave', () => {
  const { timers, queue } = createQueue();
  queue.push({ id: 1 });
  timers.advance(1000);
  queue.setHovered(1, true);
  timers.advance(5000);
  assert.equal(timers.pendingCount, 0);
  assert.deepEqual(queue.toasts.map((toast) => toast.id), [1]);

  queue.setHovered(1, false);
  timers.advance(3999);
  assert.deepEqual(queue.toasts.map((toast) => toast.id), [1]);
  timers.advance(1);
  assert.deepEqual(queue.toasts, []);
});

test('hover and focus require both to clear before resuming', () => {
  const { timers, queue } = createQueue();
  queue.push({ id: 1 });
  timers.advance(1000);
  queue.setHovered(1, true);
  queue.setFocused(1, true);
  timers.advance(5000);
  assert.equal(timers.pendingCount, 0);

  queue.setHovered(1, false);
  timers.advance(5000);
  assert.equal(timers.pendingCount, 0, 'blurring still focused toast must stay paused');
  assert.deepEqual(queue.toasts.map((toast) => toast.id), [1]);

  queue.setFocused(1, false);
  timers.advance(3999);
  assert.deepEqual(queue.toasts.map((toast) => toast.id), [1]);
  timers.advance(1);
  assert.deepEqual(queue.toasts, []);
});

test('shouldResumeOnBlur ignores focus moves within the same toast', () => {
  const undoButton = {} as EventTarget;
  const outside = {} as EventTarget;
  const toast = { contains: (node: Node | null) => node === undoButton };

  assert.equal(shouldResumeOnBlur(toast, undoButton), false);
  assert.equal(shouldResumeOnBlur(toast, outside), true);
  assert.equal(shouldResumeOnBlur(toast, null), true);
  assert.equal(shouldResumeOnBlur(null, undoButton), true);
});

test('dispose clears every pending timer', () => {
  const { timers, changes, queue } = createQueue();
  queue.push({ id: 1 });
  queue.push({ id: 2, undo: () => {/* empty */} });
  assert.equal(timers.pendingCount, 2);

  queue.dispose();
  assert.equal(timers.pendingCount, 0);
  assert.deepEqual(queue.toasts, []);

  const emitted = changes.length;
  timers.advance(20_000);
  assert.deepEqual(timers.fired, []);
  assert.equal(changes.length, emitted);
});

test('keeps the default 5000ms duration and 8000ms duration for undo toasts', () => {
  const regular = createQueue();
  regular.queue.push({ id: 1 });
  regular.timers.advance(4999);
  assert.equal(regular.queue.toasts.length, 1);
  regular.timers.advance(1);
  assert.equal(regular.queue.toasts.length, 0);

  const undoable = createQueue();
  undoable.queue.push({ id: 2, undo: () => {/* empty */} });
  undoable.timers.advance(7999);
  assert.equal(undoable.queue.toasts.length, 1);
  undoable.timers.advance(1);
  assert.equal(undoable.queue.toasts.length, 0);
});
