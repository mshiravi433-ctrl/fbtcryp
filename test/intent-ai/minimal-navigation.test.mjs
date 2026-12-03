import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const ui = readFileSync('src/components/IntentAIUnified.jsx', 'utf8');
const more = readFileSync('src/components/intent-neural/NeuralMoreMenu.jsx', 'utf8');
test('minimal chat keeps navigation and actions available in the drawer', () => {
  const header = ui.slice(ui.indexOf('<header className="iaos-header"'), ui.indexOf("{aiTab === 'chat' && ("));
  for (const term of ['intent-ai-nav-toggle', 'iaos-nav-drawer', "'agents'", "'activity'", "'more'", 'کورتکس', 'فرماندهی عصبی', 'عمق پاسخ', 'serverReachable', 'setDrawerOpen(true)', 'setAiTab(tab)']) assert.ok(header.includes(term), term);
  /* The header emblem is driven by resolveCoreState, which folds
     serverReachable === false into 'offline' (plus warn/processing) — the
     wiring the old literal pinned, kept honest through one function. */
  assert.match(header, /<NeuralCore state=\{coreState\}/);
  assert.match(ui, /resolveCoreState\(\{ thinkingState, serverReachable, hasError/);
  assert.doesNotMatch(header, /ThinkingOrb/);
  assert.match(header, /intent-ai-new-season/);
  assert.doesNotMatch(header, /navigate\('\/ai-trade'\)/);
  assert.match(ui, /intent-ai-trade-shortcut/);
  assert.doesNotMatch(ui, /className="tag-tabbar"|className="fbt-sidebar"|className="iaos-action-btn"|data-testid="neural-intelligence-composer"/);
  assert.doesNotMatch(more, /id: 'multimodel'/);
});

test('the command bar is full-width and the menu is a full-screen icon popup', () => {
  /* «هدر فیکس و تمام‌عرض»: the header must sit OUTSIDE the shell (a child of
     the page), or it can only ever be a floating card inside the 760px column. */
  const headerAt = ui.indexOf('<header className="iaos-header"');
  const shellAt = ui.indexOf('<div className="iaos-shell">');
  assert.ok(headerAt > -1 && shellAt > -1, 'header and shell exist');
  assert.ok(headerAt < shellAt, 'header precedes the shell — it is a page-level bar');
  const header = ui.slice(headerAt, ui.indexOf("{aiTab === 'chat' && ("));
  const css = readFileSync('src/styles/fbt-neural-command.css', 'utf8');
  assert.match(css, /\.fbt-neural\.tag-page \.iaos-header,[\s\S]*?position: sticky;[\s\S]*?top: 0;/);
  /* «منو پاپ‌آپ تمام‌صفحهٔ مدرن با آیکون» */
  for (const term of ['iaos-nav-tile', 'iaos-nav-tile-icon', 'iaos-nav-tile-label']) assert.ok(header.includes(term), term);
  assert.match(css, /\.iaos-nav-drawer \{[\s\S]*?width: 100%; height: 100%;/);
  assert.match(css, /\.iaos-nav-links \{ display: grid; grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);/);
});

test('suggested-action chips carry no black background', () => {
  /* «پیشنهاد عمل بدون پس‌زمینه سیاه» — in every sheet that styles them. */
  const fbt = readFileSync('src/styles/fbt-neural-command.css', 'utf8');
  const os = readFileSync('src/styles/intent-ai-os.css', 'utf8');
  const nc = readFileSync('src/styles/neural-command.css', 'utf8');
  assert.match(fbt, /\.fbt-neural\.tag-page \.iaos-suggestion \{[\s\S]*?background: transparent;/);
  assert.match(fbt, /\.fbt-empty-action \{[\s\S]*?background: transparent;/);
  assert.match(os, /\.iaos-suggestion \{[\s\S]*?background: transparent;/);
  assert.doesNotMatch(nc, /\.nc-page \.iaos-suggestion \{[^}]*background: var\(--nc-surface\)/);
});
test('thinking has a single accessible indicator and gateway status is independent of monitors', () => {
  assert.match(ui, /className="iaos-thinking-indicator" role="status"/);
  assert.doesNotMatch(ui, /className="iaos-bubble iaos-thinking-v6"/);
  assert.match(ui, /setServerReachable\(gateway\.status === 'fulfilled' && gateway\.value\?\.ok === true\)/);
});
