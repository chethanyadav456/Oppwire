import assert from 'node:assert/strict';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer, type ViteDevServer } from 'vite';
import type { DetailPanelProps, MediaStripProps, ToastMessage } from '../ui/types.ts';

const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function findElement(node: React.ReactNode, match: (el: React.ReactElement) => boolean): React.ReactElement | undefined {
  if (Array.isArray(node)) {
    for (const child of node) {
      const hit = findElement(child, match);
      if (hit) return hit;
    }
    return undefined;
  }
  if (!React.isValidElement(node)) return undefined;
  if (match(node)) return node;
  return findElement((node.props as { children?: React.ReactNode }).children, match);
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function stubClipboard(writeText: (text: string) => Promise<void>) {
  Object.defineProperty(globalThis.navigator, 'clipboard', { configurable: true, value: { writeText } });
}

describe('MediaStrip and DetailPanel media actions', () => {
  let vite: ViteDevServer;
  let MediaStrip: (props: MediaStripProps) => React.ReactElement;
  let DetailPanel: React.ComponentType<DetailPanelProps>;
  let CopyLinkButton: (props: { url?: string | null; onToast?: (t: ToastMessage) => void }) => React.ReactElement;

  before(async () => {
    vite = await createServer({ root: APP_DIR, logLevel: 'silent', server: { middlewareMode: true }, appType: 'custom' });
    const [mediaMod, detailMod] = await Promise.all([
      vite.ssrLoadModule('/src/ui/MediaStrip.tsx'),
      vite.ssrLoadModule('/src/ui/DetailPanel.tsx'),
    ]);
    MediaStrip = mediaMod.MediaStrip;
    DetailPanel = detailMod.DetailPanel;
    CopyLinkButton = detailMod.CopyLinkButton;
  });

  after(async () => {
    await vite?.close();
  });

  test('MediaStrip renders tile buttons that call onOpen when provided', () => {
    let opened = 0;
    const tree = MediaStrip({ items: [{ kind: 'image', alt: 'Event poster' }], onOpen: () => { opened++; } });
    const button = findElement(tree, (el) => el.type === 'button');
    assert.ok(button, 'expected an interactive tile button');
    const props = button.props as { type?: string; 'aria-label'?: string; onClick?: () => void };
    assert.equal(props.type, 'button');
    assert.equal(props['aria-label'], 'Open original post: Event poster');
    props.onClick?.();
    assert.equal(opened, 1);
  });

  test('MediaStrip keeps tiles non-interactive without onOpen', () => {
    const html = renderToStaticMarkup(React.createElement(MediaStrip, { items: [{ kind: 'image', alt: 'Event poster' }] }));
    assert.doesNotMatch(html, /<button/);
    assert.match(html, /<div class="ow-media__tile" title="Event poster">/);
  });

  const detailPost: DetailPanelProps['post'] = {
    source: 'linkedin', author: 'HackHyd', category: 'opportunity', priority: 3,
    summary: 'Summary text', url: 'https://example.com/post/1', media: [{ kind: 'image', alt: 'Event poster' }],
  };

  test('DetailPanel renders Copy link next to Open original and forwards onOpen to MediaStrip', () => {
    const html = renderToStaticMarkup(React.createElement(DetailPanel, { post: detailPost, onOpen: () => {/* empty */}, onToast: () => {/* empty */} }));
    const actions = html.match(/<div class="ow-detail__actions">([\s\S]*?)<\/div>/)?.[1] ?? '';
    const open = actions.indexOf('Open original');
    const copy = actions.indexOf('Copy link');
    assert.ok(open >= 0, 'Open original should be in the actions row');
    assert.ok(copy > open, 'Copy link should follow Open original');
    assert.match(html, /<button[^>]+class="ow-media__tile ow-media__tile--action"[^>]+aria-label="Open original post: Event poster"/);
  });

  test('DetailPanel leaves media tiles non-interactive when it has no onOpen', () => {
    const html = renderToStaticMarkup(React.createElement(DetailPanel, { post: detailPost }));
    assert.doesNotMatch(html, /ow-media__tile--action/);
    assert.match(html, /<div class="ow-media__tile" title="Event poster">/);
  });

  test('CopyLinkButton copies the post url and toasts success on click', async () => {
    const written: string[] = [];
    stubClipboard(async (text) => { written.push(text); });
    const toasts: ToastMessage[] = [];
    const button = CopyLinkButton({ url: 'https://example.com/post/1', onToast: (t) => { toasts.push(t); } });
    (button.props as { onClick: () => void }).onClick();
    await flush();
    assert.deepEqual(written, ['https://example.com/post/1']);
    assert.deepEqual(toasts, [{ title: 'Link copied', tone: 'ok' }]);
  });

  test('CopyLinkButton toasts a clipboard failure instead of throwing', async () => {
    stubClipboard(() => Promise.reject(new Error('denied')));
    const toasts: ToastMessage[] = [];
    const button = CopyLinkButton({ url: 'https://example.com/post/1', onToast: (t) => { toasts.push(t); } });
    (button.props as { onClick: () => void }).onClick();
    await flush();
    assert.deepEqual(toasts, [{ title: 'Could not copy link', body: 'denied', tone: 'error' }]);
  });
});
