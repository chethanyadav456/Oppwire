import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ToastMessage } from '../ui/types.ts';
import { copyText } from './clipboard.ts';

function collect() {
  const toasts: ToastMessage[] = [];
  return { toasts, notify: (t: ToastMessage) => { toasts.push(t); } };
}

test('copyText writes the text and confirms with a toast', async () => {
  const written: string[] = [];
  const { toasts, notify } = collect();
  await copyText('https://example.com/post/1', notify, { writeText: async (text) => { written.push(text); } });
  assert.deepEqual(written, ['https://example.com/post/1']);
  assert.deepEqual(toasts, [{ title: 'Link copied', tone: 'ok' }]);
});

test('copyText reports a rejected clipboard write without rejecting itself', async () => {
  const { toasts, notify } = collect();
  await copyText('https://example.com/post/1', notify, { writeText: () => Promise.reject(new Error('denied')) });
  assert.deepEqual(toasts, [{ title: 'Could not copy link', body: 'denied', tone: 'error' }]);
});

test('copyText reports an unavailable clipboard', async () => {
  const { toasts, notify } = collect();
  await copyText('https://example.com/post/1', notify, undefined);
  assert.deepEqual(toasts, [{ title: 'Could not copy link', body: 'Clipboard is not available.', tone: 'error' }]);
});

test('copyText reports a synchronous clipboard failure', async () => {
  const { toasts, notify } = collect();
  await copyText('https://example.com/post/1', notify, { writeText: () => { throw new Error('blocked'); } });
  assert.deepEqual(toasts, [{ title: 'Could not copy link', body: 'blocked', tone: 'error' }]);
});

test('copyText does not touch the clipboard without text', async () => {
  const { toasts, notify } = collect();
  let calls = 0;
  await copyText(undefined, notify, { writeText: async () => { calls++; } });
  assert.equal(calls, 0);
  assert.deepEqual(toasts, [{ title: 'Nothing to copy', tone: 'warn' }]);
});
