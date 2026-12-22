/** Installs the jsdom globals. Must be imported BEFORE anything that loads react-dom:
 * React feature-detects input event support once at module load, so a late document
 * silently disables onChange extraction. */
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/', pretendToBeVisual: true });
const w = dom.window as unknown as Record<string, unknown>;
for (const key of ['window', 'document', 'navigator', 'HTMLElement', 'Element', 'Node', 'Event', 'KeyboardEvent', 'MouseEvent', 'CustomEvent', 'InputEvent', 'FocusEvent', 'DocumentFragment', 'getComputedStyle', 'localStorage', 'MutationObserver', 'SVGElement']) {
  if (w[key] !== undefined) Object.defineProperty(globalThis, key, { value: w[key], writable: true, configurable: true });
}
const g = globalThis as Record<string, unknown>;
g.requestAnimationFrame = (fn: () => void) => setTimeout(fn, 0);
g.cancelAnimationFrame = (id: number) => clearTimeout(id);
(dom.window as unknown as Record<string, unknown>).matchMedia = () => ({ matches: false, media: '', addEventListener: () => {/* empty */}, removeEventListener: () => {/* empty */}, addListener: () => {/* empty */}, removeListener: () => {/* empty */}, onchange: null, dispatchEvent: () => false });
(dom.window as unknown as { Element: { prototype: Record<string, unknown> } }).Element.prototype.scrollIntoView ??= () => {/* empty */};
g.IS_REACT_ACT_ENVIRONMENT = true;
