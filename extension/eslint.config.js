import js from '@eslint/js';
import globals from 'globals';

// Content scripts and the service worker share the extension APIs but not the DOM
// globals of the popup page, so each area gets its own environment.
export default [
  { ignores: ['node_modules/**', 'test/fixtures/**'] },
  js.configs.recommended,
  {
    files: ['content/**/*.js', 'extractors/**/*.js', 'lib/**/*.js', 'background/**/*.js'],
    languageOptions: {
      globals: { ...globals.browser, chrome: 'readonly', browser: 'readonly' },
    },
    rules: {
      // logs belong in lib/log.js behind the dev check; the two documented exceptions carry disable directives
      'no-console': 'error',
    },
  },
  {
    files: ['popup/**/*.js'],
    languageOptions: {
      globals: { ...globals.browser, chrome: 'readonly', browser: 'readonly' },
    },
  },
  {
    // capture-fixture is pasted into a page's DevTools console, so it gets the page environment
    files: ['scripts/capture-fixture.js'],
    languageOptions: {
      globals: { ...globals.browser },
    },
  },
  {
    files: ['scripts/**/*.mjs', 'test/**/*.js', 'eslint.config.js'],
    languageOptions: {
      globals: { ...globals.node },
    },
  },
  {
    // tests stub the extension APIs and a browser-ish environment
    files: ['test/**/*.js'],
    languageOptions: {
      globals: { ...globals.node, ...globals.browser, chrome: 'readonly', browser: 'readonly', indexedDB: 'readonly' },
    },
  },
];
