import type { ToastMessage } from '../ui/types.ts';

export interface ClipboardLike {
  writeText(text: string): Promise<void>;
}

export interface CopyOptions {
  clipboard?: ClipboardLike;
  copied?: string;
  failed?: string;
}

/**
 * Copies text and reports the outcome through `notify`, so a missing clipboard
 * or a rejected write never surfaces as an unhandled rejection.
 */
export async function copyText(
  text: string | null | undefined,
  notify: (t: ToastMessage) => void,
  options: CopyOptions = {},
): Promise<void> {
  if (!text) {
    notify({ title: 'Nothing to copy', tone: 'warn' });
    return;
  }
  const { copied = 'Link copied', failed = 'Could not copy link' } = options;
  try {
    const clipboard = 'clipboard' in options ? options.clipboard : globalThis.navigator?.clipboard;
    if (!clipboard?.writeText) throw new Error('Clipboard is not available.');
    await clipboard.writeText(text);
  } catch (e) {
    notify({ title: failed, body: e instanceof Error ? e.message : String(e), tone: 'error' });
    return;
  }
  notify({ title: copied, tone: 'ok' });
}
