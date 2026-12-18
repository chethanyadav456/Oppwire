import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer, type ViteDevServer } from 'vite';

const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function installBrowserStubs() {
  const store = new Map<string, string>();
  const noop = () => {/* empty */};
  const docEl = { dataset: {} as Record<string, string>, classList: { toggle: noop } };
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
  };
  (globalThis as Record<string, unknown>).document = {
    documentElement: docEl,
    querySelector: () => null,
    addEventListener: noop,
    removeEventListener: noop,
  };
  (globalThis as Record<string, unknown>).window = {
    matchMedia: () => ({ matches: true, addEventListener: noop, removeEventListener: noop }),
    open: noop,
  };
  return { store };
}

function attrsMap(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /([a-zA-Z0-9_:-]+)(?:="([^"]*)")?/g;
  for (let m = re.exec(raw); m; m = re.exec(raw)) out[m[1].toLowerCase()] = m[2] ?? '';
  return out;
}

function stripTags(html: string): string {
  return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

function findAllTags(html: string, tag: string) {
  const re = new RegExp(`<${tag}(?:\\s+([^>]*?))?>([\\s\\S]*?)</${tag}>`, 'gi');
  const matches: Array<{ attrs: Record<string, string>; inner: string }> = [];
  for (let m = re.exec(html); m; m = re.exec(html)) {
    matches.push({ attrs: attrsMap(m[1] ?? ''), inner: m[2] });
  }
  return matches;
}

function findOpenTags(html: string, tag: string) {
  const re = new RegExp(`<${tag}(?:\\s+([^>]*?))?/?>`, 'gi');
  const matches: Array<Record<string, string>> = [];
  for (let m = re.exec(html); m; m = re.exec(html)) matches.push(attrsMap(m[1] ?? ''));
  return matches;
}

function collectIds(html: string): Set<string> {
  const ids = new Set<string>();
  const re = /\sid="([^"]+)"/g;
  for (let m = re.exec(html); m; m = re.exec(html)) ids.add(m[1]);
  return ids;
}

function collectLabelsFor(html: string): Set<string> {
  const fors = new Set<string>();
  for (const label of findAllTags(html, 'label')) {
    if (label.attrs.for && stripTags(label.inner)) fors.add(label.attrs.for);
  }
  return fors;
}

function assertAccessibleMarkup(name: string, html: string) {
  const ids = collectIds(html);
  const labelFors = collectLabelsFor(html);

  for (const btn of findAllTags(html, 'button')) {
    const label = btn.attrs['aria-label'] || (btn.attrs['aria-labelledby'] && ids.has(btn.attrs['aria-labelledby']) ? 'ref' : '') || stripTags(btn.inner);
    assert.ok(label, `${name}: <button> missing accessible name (${JSON.stringify(btn.attrs)})`);
  }

  for (const inp of findOpenTags(html, 'input')) {
    const hasLabel = !!(inp['aria-label'] || (inp['aria-labelledby'] && ids.has(inp['aria-labelledby'])) || (inp.id && labelFors.has(inp.id)));
    assert.ok(hasLabel, `${name}: <input> missing accessible label (${JSON.stringify(inp)})`);
  }

  for (const ta of findOpenTags(html, 'textarea')) {
    const hasLabel = !!(ta['aria-label'] || (ta['aria-labelledby'] && ids.has(ta['aria-labelledby'])) || (ta.id && labelFors.has(ta.id)));
    assert.ok(hasLabel, `${name}: <textarea> missing accessible label (${JSON.stringify(ta)})`);
  }

  for (const img of findOpenTags(html, 'img')) {
    assert.ok('alt' in img, `${name}: <img> missing alt attribute (${JSON.stringify(img)})`);
  }

  for (const svg of findOpenTags(html, 'svg')) {
    const hidden = svg['aria-hidden'] === 'true';
    const labeled = svg.role === 'img' && !!svg['aria-label'];
    assert.ok(hidden || labeled, `${name}: <svg> must be aria-hidden="true" or role="img" with aria-label (${JSON.stringify(svg)})`);
  }

  for (const art of findOpenTags(html, 'article')) {
    assert.equal(art['aria-selected'], undefined, `${name}: <article> must not use invalid aria-selected`);
  }
}

describe('accessibility audit', () => {
  let vite: ViteDevServer;
  let mods: {
    StoreProvider: React.ComponentType<{ children: React.ReactNode }>;
    SelectionProvider: React.ComponentType<{ children: React.ReactNode }>;
    Shell: React.ComponentType;
    KitchenSink: React.ComponentType;
    Today: React.ComponentType<{ go: () => void }>;
    Feed: React.ComponentType<{ isSavedOnly?: boolean }>;
    Calendar: React.ComponentType;
    Sources: React.ComponentType;
    AiSettings: React.ComponentType;
    Preferences: React.ComponentType;
    Onboarding: React.ComponentType<{ onDone: () => void }>;
    PairingDialog: React.ComponentType<{ onClose: () => void }>;
    UI: Record<string, React.ComponentType<Record<string, unknown>>>;
  };
  let storageStore: Map<string, string>;

  before(async () => {
    storageStore = installBrowserStubs().store;
    vite = await createServer({
      root: APP_DIR,
      logLevel: 'silent',
      server: { middlewareMode: true },
      appType: 'custom',
    });
    const [storeMod, selMod, shellMod, sinkMod, todayMod, feedMod, calMod, srcMod, aiMod, prefMod, onbMod, pairMod, uiMod] = await Promise.all([
      vite.ssrLoadModule('/src/data/store.tsx'),
      vite.ssrLoadModule('/src/app/selection.tsx'),
      vite.ssrLoadModule('/src/app/Shell.tsx'),
      vite.ssrLoadModule('/src/kitchen/KitchenSink.tsx'),
      vite.ssrLoadModule('/src/screens/Today.tsx'),
      vite.ssrLoadModule('/src/screens/Feed.tsx'),
      vite.ssrLoadModule('/src/screens/Calendar.tsx'),
      vite.ssrLoadModule('/src/screens/Sources.tsx'),
      vite.ssrLoadModule('/src/screens/AiSettings.tsx'),
      vite.ssrLoadModule('/src/screens/Preferences.tsx'),
      vite.ssrLoadModule('/src/screens/Onboarding.tsx'),
      vite.ssrLoadModule('/src/screens/PairingDialog.tsx'),
      vite.ssrLoadModule('/src/ui/index.ts'),
    ]);
    mods = {
      StoreProvider: storeMod.StoreProvider,
      SelectionProvider: selMod.SelectionProvider,
      Shell: shellMod.Shell,
      KitchenSink: sinkMod.KitchenSink,
      Today: todayMod.Today,
      Feed: feedMod.Feed,
      Calendar: calMod.Calendar,
      Sources: srcMod.Sources,
      AiSettings: aiMod.AiSettings,
      Preferences: prefMod.Preferences,
      Onboarding: onbMod.Onboarding,
      PairingDialog: pairMod.PairingDialog,
      UI: uiMod,
    };
  });

  after(async () => {
    await vite?.close();
  });

  function wrap(el: React.ReactElement) {
    return renderToStaticMarkup(
      React.createElement(mods.StoreProvider, null, React.createElement(mods.SelectionProvider, null, el)),
    );
  }

  test('every screen renders accessible controls, labels, and images', () => {
    storageStore.set('oppwire.onboarded', 'true');
    const cases: Array<[string, React.ReactElement]> = [
      ['KitchenSink', React.createElement(mods.KitchenSink)],
      ['Shell', React.createElement(mods.Shell)],
      ['Today', React.createElement(mods.Today, { go: () => {/* empty */} })],
      ['Feed', React.createElement(mods.Feed)],
      ['Saved', React.createElement(mods.Feed, { isSavedOnly: true })],
      ['Calendar', React.createElement(mods.Calendar)],
      ['Sources', React.createElement(mods.Sources)],
      ['AiSettings', React.createElement(mods.AiSettings)],
      ['Preferences', React.createElement(mods.Preferences)],
      ['Onboarding', React.createElement(mods.Onboarding, { onDone: () => {/* empty */} })],
      ['PairingDialog', React.createElement(mods.PairingDialog, { onClose: () => {/* empty */} })],
    ];
    for (const [name, el] of cases) {
      const html = wrap(el);
      assertAccessibleMarkup(name, html);
    }
  });

  test('Shell provides skip link, navigation landmark, and main target', () => {
    storageStore.set('oppwire.onboarded', 'true');
    const html = wrap(React.createElement(mods.Shell));
    assert.match(html, /class="skip-link" href="#main-content"/);
    assert.match(html, /<nav[^>]+aria-label="Main"/);
    assert.match(html, /<main[^>]+id="main-content"[^>]+tabindex="-1"/i);
  });

  test('Calendar month grid uses WAI-ARIA grid structure and roving tabindex', () => {
    storageStore.delete('oppwire.view.calendar');
    const html = wrap(React.createElement(mods.Calendar));
    assert.match(html, /role="grid"/);
    assert.match(html, /role="row"/);
    assert.match(html, /role="columnheader"/);
    const cells = findOpenTags(html, 'div').filter((a) => a.role === 'gridcell');
    assert.ok(cells.length >= 28, 'expected calendar gridcells');
    const zeroTabs = cells.filter((c) => c.tabindex === '0');
    assert.equal(zeroTabs.length, 1, 'exactly one gridcell should have tabindex="0"');
    for (const c of cells) assert.ok(c['aria-label'], 'each gridcell needs a descriptive aria-label');
  });

  test('CommandPalette modal exposes combobox, activedescendant, and aria-modal', () => {
    const html = renderToStaticMarkup(
      React.createElement(mods.UI.CommandPalette, {
        groups: [{ label: 'Go to', items: [{ label: 'Today' }, { label: 'Feed' }] }],
        onClose: () => {/* empty */},
      }),
    );
    assert.match(html, /role="dialog"[^>]*aria-modal="true"/);
    assert.match(html, /role="combobox"/);
    assert.match(html, /aria-activedescendant="[^"]+"/);
  });

  test('BrowserRow says never seen for a browser that has not synced yet', () => {
    const html = renderToStaticMarkup(React.createElement(mods.UI.BrowserRow, { name: 'Chrome', lastSeen: 'never', isOnline: false }));
    assert.match(html, /never seen/);
    assert.doesNotMatch(html, /seen never/);
  });

  test('DetailPanel shows saved notes in a field that can be edited', () => {
    const html = renderToStaticMarkup(
      React.createElement(mods.UI.DetailPanel, {
        post: { source: 'linkedin', author: 'HackHyd', category: 'opportunity', priority: 5, summary: 'Summary text', notes: 'Apply by Friday' },
        defaultTab: 'notes', onNotesChange: () => {/* empty */},
      }),
    );
    assert.match(html, /<textarea[^>]*>Apply by Friday<\/textarea>/);
  });

  test('DetailPanel links tabs to tabpanel and exposes Save pressed state', () => {
    const html = renderToStaticMarkup(
      React.createElement(mods.UI.DetailPanel, {
        post: {
          source: 'linkedin', author: 'HackHyd', category: 'opportunity', priority: 5,
          summary: 'Summary text', isSaved: true,
        },
      }),
    );
    const tabs = findOpenTags(html, 'button').filter((b) => b.role === 'tab');
    assert.equal(tabs.length, 4);
    const selectedTab = tabs.find((t) => t['aria-selected'] === 'true');
    assert.ok(selectedTab?.id && selectedTab?.['aria-controls']);
    const panel = findOpenTags(html, 'div').find((d) => d.role === 'tabpanel');
    assert.equal(panel?.id, selectedTab?.['aria-controls']);
    assert.equal(panel?.['aria-labelledby'], selectedTab?.id);
    assert.match(html, /aria-pressed="true"[^>]*>.*Saved/);
  });

  test('Dialog links aria-labelledby and aria-describedby to existing elements', () => {
    const html = renderToStaticMarkup(
      React.createElement(mods.UI.Dialog, {
        title: 'Add boost rule',
        description: 'Helpful description',
        onClose: () => {/* empty */},
      }),
    );
    const ids = collectIds(html);
    const dlg = findOpenTags(html, 'div').find((d) => d.role === 'dialog');
    assert.equal(dlg?.['aria-modal'], 'true');
    assert.ok(dlg?.['aria-labelledby'] && ids.has(dlg['aria-labelledby']));
    assert.ok(dlg?.['aria-describedby'] && ids.has(dlg['aria-describedby']));
  });

  test('Calendar agenda view renders native button rows and switches in SourceRow/BoostRule are labeled', () => {
    storageStore.set('oppwire.view.calendar', JSON.stringify('agenda'));
    const calHtml = wrap(React.createElement(mods.Calendar));
    assert.match(calHtml, /<button[^>]+class="ow-agenda/);

    const srcHtml = renderToStaticMarkup(React.createElement(mods.UI.SourceRow, { source: 'linkedin' }));
    assert.match(srcHtml, /role="switch"[^>]+aria-label="Collect from LinkedIn"/);

    const ruleHtml = renderToStaticMarkup(React.createElement(mods.UI.BoostRule, { condition: 'location is Hyderabad', boost: 1 }));
    assert.match(ruleHtml, /role="switch"[^>]+aria-label="Enable rule: location is Hyderabad"/);

    const selectHtml = renderToStaticMarkup(
      React.createElement(mods.UI.Select, {
        label: 'Source',
        isDefaultOpen: true,
        options: [{ value: 'linkedin', label: 'LinkedIn' }],
      }),
    );
    assert.match(selectHtml, /aria-controls="[^"]+"/);
    assert.match(selectHtml, /role="listbox"/);
  });

  test('CSS includes focus-visible outlines, reduced-motion rules, and WCAG AA token contrast', () => {
    const appCss = fs.readFileSync(path.join(APP_DIR, 'src/styles/app.css'), 'utf8');
    const bundleCss = fs.readFileSync(path.join(APP_DIR, 'src/styles/bundle.css'), 'utf8');
    const tokensCss = fs.readFileSync(path.join(APP_DIR, 'src/styles/tokens.css'), 'utf8');

    assert.match(appCss, /@media \(prefers-reduced-motion: reduce\)/);
    assert.match(bundleCss, /@media \(prefers-reduced-motion: reduce\)[\s\S]*transition: none/);
    assert.match(bundleCss, /\.ow-cmd__search:focus-within/);
    assert.match(bundleCss, /\.ow-cal__ev[\s\S]*:focus-visible/);
    assert.match(appCss, /\.skip-link:focus/);

    const lum = (hex: string) => {
      const [r, g, b] = hex.slice(1, 7).match(/../g)!.map((x) => {
        const c = parseInt(x, 16) / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const cr = (fg: string, bg: string) => {
      const l1 = lum(fg), l2 = lum(bg);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    };
    const parseVars = (block: string) => {
      const vars: Record<string, string> = {};
      for (const m of block.matchAll(/(--[a-z0-9-]+):\s*(#[0-9a-f]{6,8})/gi)) vars[m[1]] = m[2];
      return vars;
    };
    const darkBlock = tokensCss.match(/:root, \[data-theme="dark"\] \{([\s\S]*?)\}/)?.[1] ?? '';
    const lightBlock = tokensCss.match(/\[data-theme="light"\] \{([\s\S]*?)\}/)?.[1] ?? '';
    for (const [name, vars] of [['dark', parseVars(darkBlock)], ['light', parseVars(lightBlock)]] as const) {
      for (const bgKey of ['--bg', '--surface', '--surface-raised', '--surface-hover', '--surface-selected']) {
        for (const fgKey of ['--text', '--text-muted', '--text-faint', '--accent-text', '--status-ok', '--status-warn', '--status-error']) {
          assert.ok(cr(vars[fgKey], vars[bgKey]) >= 4.5, `${name} ${fgKey} on ${bgKey} below 4.5:1`);
        }
        assert.ok(cr(vars['--border-strong'], vars[bgKey]) >= 3.0, `${name} --border-strong on ${bgKey} below 3.0:1`);
      }
      assert.ok(cr(vars['--on-accent'], vars['--accent']) >= 4.5, `${name} --on-accent on --accent below 4.5:1`);
    }
  });
});
