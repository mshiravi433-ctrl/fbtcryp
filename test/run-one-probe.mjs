#!/usr/bin/env node
/** Ad-hoc runner for a single pre-bundled panel probe, mirroring run.mjs's installDom. */
import { JSDOM } from 'jsdom';

const probePath = process.argv[2];
if (!probePath) { console.error('usage: node run-one-probe.mjs <bundled-probe.js>'); process.exit(2); }

function installDom(html = '<!doctype html><html><body><div id="r"></div></body></html>') {
  const dom = new JSDOM(html, { url: 'https://localhost/', pretendToBeVisual: true });
  const w = dom.window;
  global.window = w;
  global.document = w.document;
  /* jsdom exposes the event constructors on the window only; a probe that
     dispatches a real click (the Smart Money desk does) needs them in scope —
     the same list test/run.mjs installs, so one probe behaves identically
     whichever runner drives it. */
  for (const k of ['HTMLElement', 'Element', 'localStorage', 'CustomEvent', 'Node', 'SVGElement', 'Event', 'MutationObserver',
    'MouseEvent', 'KeyboardEvent', 'PointerEvent']) {
    if (w[k]) global[k] = w[k];
  }
  for (const k of ['requestAnimationFrame', 'cancelAnimationFrame', 'getComputedStyle']) {
    if (w[k]) global[k] = w[k].bind(w);
  }
  global.matchMedia = w.matchMedia
    ? w.matchMedia.bind(w)
    : () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  // jsdom has no layout engine or native scrolling; real browsers do.
  if (w.HTMLElement && !w.HTMLElement.prototype.scrollIntoView) {
    w.HTMLElement.prototype.scrollIntoView = function scrollIntoView() {};
  }
  Object.defineProperty(global, 'navigator', { value: w.navigator, configurable: true });
  global.IS_REACT_ACT_ENVIRONMENT = true;
  return dom;
}

const dom = installDom();
const realError = console.error;
console.error = (...a) => {
  const s = String(a[0] ?? '');
  if (s.includes('useLayoutEffect') || s.includes('act(') || s.includes('not wrapped')) return;
  if (s.includes('Not implemented')) return;
  if (s.includes('ReactDOMTestUtils.act') || s.includes('is deprecated')) return;
  if (s.includes('React Router Future Flag')) return;
  realError(...a);
};

const { run } = await import(probePath);
const results = await run(dom.window.document.getElementById('r'));
const fails = results.filter((r) => !r[1]);
/* The third element is the probe's own diagnosis — printing it only on failure
   keeps a green run readable and a red one debuggable (a bare ✗ that says
   nothing cost an hour on the Solana-once pin). */
for (const [name, ok, detail] of results) {
  console.log(`  ${ok ? '✓' : '✗'} ${name}${!ok && detail ? `\n      ${detail}` : ''}`);
}
console.log(`\npassed ${results.length - fails.length}/${results.length}`);
process.exit(fails.length ? 1 : 0);
