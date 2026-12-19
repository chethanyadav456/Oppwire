import type { ToastMessage } from '../ui/types.ts';

export interface ClipboardLike {
  writeText(text: string): Promise<void>;
}

/**
 * Copies text and reports the outcome through `notify`, so a missing clipboard
 * or a rejected write never surfaces as an unhandled rejection.
 */
export function copyText(
  text: string | null | undefined,
  notify: (t: ToastMessage) => void,
  clipboard: ClipboardLike | undefined = typeof navigator === 'undefined' ? undefined : navigator.clipboard,
): Promise<void> {
  if (!text) {
    notify({ title: 'Nothing to copy', tone: 'warn' });
    return Promise.resolve();
  }
  let write: Promise<void> | undefined;
  try {
    write = clipboard?.writeText?.(text);
  } catch (e) {
    notify({ title: 'Could not copy link', body: e instanceof Error ? e.message : String(e), tone: 'error' });
    return Promise.resolve();
  }
  if (!write) {
    notify({ title: 'Could not copy link', body: 'Clipboard is not available.', tone: 'error' });
    return Promise.resolve();
  }
  return write.then(
    () => { notify({ title: 'Link copied', tone: 'ok' }); },
    (e: unknown) => { notify({ title: 'Could not copy link', body: e instanceof Error ? e.message : String(e), tone: 'error' }); },
  );
}
