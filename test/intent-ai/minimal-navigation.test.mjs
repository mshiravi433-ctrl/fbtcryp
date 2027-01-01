import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const ui = readFileSync('src/components/IntentAIUnified.jsx', 'utf8');
const menu = readFileSync('src/components/intent-neural/AssistantNavigation.jsx', 'utf8');
const more = readFileSync('src/components/intent-neural/NeuralMoreMenu.jsx', 'utf8');
test('minimal chat keeps navigation and actions available in the drawer', () => {
  const header = ui.slice(ui.indexOf('<header className="iaos-header"'), ui.indexOf("{aiTab === 'chat' && ("));
  for (const term of ['intent-ai-nav-toggle', 'AssistantNavigation', 'serverReachable', 'setDrawerOpen(true)', 'onTab={setAiTab}']) assert.ok(header.includes(term), term);
  for (const term of ['iaos-nav-drawer', "'agents'", "'activity'", "'more'", "copy('cortex')", "copy('command')", "copy('depth')"]) assert.ok(menu.includes(term), term);
  assert.match(header, /<NeuralCore state=\{serverReachable === false \? 'offline' : 'idle'\}/);
  assert.doesNotMatch(header, /ThinkingOrb/);
  assert.match(header, /intent-ai-new-season/);
  assert.doesNotMatch(header, /navigate\('\/ai-trade'\)/);
  assert.match(menu, /intent-ai-menu-trade/);
  assert.doesNotMatch(ui, /intent-ai-trade-shortcut/);
  assert.doesNotMatch(ui, /className="tag-tabbar"|className="fbt-sidebar"|className="iaos-action-btn"|data-testid="neural-intelligence-composer"/);
  assert.doesNotMatch(more, /id: 'multimodel'/);
});
test('thinking has a single accessible indicator and gateway status is independent of monitors', () => {
  assert.match(ui, /className="iaos-thinking-indicator" role="status"/);
  assert.doesNotMatch(ui, /className="iaos-bubble iaos-thinking-v6"/);
  assert.match(ui, /setServerReachable\(gateway\.status === 'fulfilled' && gateway\.value\?\.ok === true\)/);
});
