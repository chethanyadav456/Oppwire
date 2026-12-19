import type { ToastMessage } from '../ui/types.ts';

export interface ClipboardLike {
  writeText(text: string): Promise<void>;
}

export interface CopyOptions {
  /** Defaults to the browser clipboard. */
  clipboard?: ClipboardLike;
  /** Toast title when the write succeeds; the failure title is `failed`. */
  copied?: string;
  failed?: string;
}

/**
 * Copies text and reports the outcome through `notify`, so a missing clipboard
 * or a rejected write never surfaces as an unhandled rejection.
 */
export function copyText(
  text: string | null | undefined,
  notify: (t: ToastMessage) => void,
  { clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard, copied = 'Link copied', failed = 'Could not copy link' }: CopyOptions = {},
): Promise<void> {
  if (!text) {
    notify({ title: 'Nothing to copy', tone: 'warn' });
    return Promise.resolve();
  }
  let write: Promise<void> | undefined;
  try {
    write = clipboard?.writeText?.(text);
  } catch (e) {
    notify({ title: failed, body: e instanceof Error ? e.message : String(e), tone: 'error' });
    return Promise.resolve();
  }
  if (!write) {
    notify({ title: failed, body: 'Clipboard is not available.', tone: 'error' });
    return Promise.resolve();
  }
  return write.then(
    () => { notify({ title: copied, tone: 'ok' }); },
    (e: unknown) => { notify({ title: failed, body: e instanceof Error ? e.message : String(e), tone: 'error' }); },
  );
}
