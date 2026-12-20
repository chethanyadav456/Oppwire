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
  await copyText('https://example.com/post/1', notify, { clipboard: { writeText: async (text) => { written.push(text); } } });
  assert.deepEqual(written, ['https://example.com/post/1']);
  assert.deepEqual(toasts, [{ title: 'Link copied', tone: 'ok' }]);
});

test('copyText reports a rejected clipboard write without rejecting itself', async () => {
  const { toasts, notify } = collect();
  await copyText('https://example.com/post/1', notify, { clipboard: { writeText: () => Promise.reject(new Error('denied')) } });
  assert.deepEqual(toasts, [{ title: 'Could not copy link', body: 'denied', tone: 'error' }]);
});

test('copyText reports an unavailable clipboard', async () => {
  const { toasts, notify } = collect();
  await copyText('https://example.com/post/1', notify, { clipboard: undefined });
  assert.deepEqual(toasts, [{ title: 'Could not copy link', body: 'Clipboard is not available.', tone: 'error' }]);
});

test('copyText reports a synchronous clipboard failure', async () => {
  const { toasts, notify } = collect();
  await copyText('https://example.com/post/1', notify, { clipboard: { writeText: () => { throw new Error('blocked'); } } });
  assert.deepEqual(toasts, [{ title: 'Could not copy link', body: 'blocked', tone: 'error' }]);
});

test('copyText does not touch the clipboard without text', async () => {
  const { toasts, notify } = collect();
  await copyText(undefined, notify, {
    get clipboard(): never { assert.fail('Unexpected clipboard access'); },
  });
  assert.deepEqual(toasts, [{ title: 'Nothing to copy', tone: 'warn' }]);
});

test('copyText reports a failure when reading the clipboard itself is blocked', async () => {
  const { toasts, notify } = collect();
  await copyText('test', notify, {
    get clipboard(): never { throw new Error('blocked'); },
  });
  assert.deepEqual(toasts, [{ title: 'Could not copy link', body: 'blocked', tone: 'error' }]);
});

test('copyText uses the caller success title', async () => {
  const { toasts, notify } = collect();
  await copyText('123456', notify, {
    clipboard: { writeText: async () => undefined },
    copied: 'Code copied',
  });
  assert.deepEqual(toasts, [{ title: 'Code copied', tone: 'ok' }]);
});

test('copyText uses the caller failure title too', async () => {
  const { toasts, notify } = collect();
  await copyText('123456', notify, {
    clipboard: { writeText: () => Promise.reject(new Error('denied')) },
    failed: 'Could not copy code',
  });
  assert.deepEqual(toasts, [{ title: 'Could not copy code', body: 'denied', tone: 'error' }]);
});
