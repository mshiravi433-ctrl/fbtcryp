/**
 * EARN — THE RULES THAT OUTLIVE THE CODE THAT HAPPENS TO FOLLOW THEM
 * ============================================================================
 * `earn-opportunities.test.js` proves the maths and `earn-live-panel.test.jsx`
 * proves the screen. Neither can prove the things that only rot in a *later*
 * commit: somebody adding an outbound link to "the venue's site", somebody
 * typing a rate into a label because the feed looked empty, somebody adding a
 * language and forgetting this screen, somebody copying the swap-URL builder
 * back into a component, or somebody hanging a blur on a card in a lazy chunk.
 *
 * Those are the pins below. They read the files as text on purpose: a lint rule
 * can be silenced inline, and a reviewer does not re-read an entire diff.
 */
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { test } from 'node:test';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
/* Comments explain WHY a rule exists and often quote the number that must not
   appear in code ("a 24% programme rate is a countdown"). Pins that read files
   as text have to look at the code, not at the reasoning around it. */
const readCode = (p) => read(p)
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/^\s*\/\/.*$/gm, '')
  .replace(/\{\/\*[\s\S]*?\*\/\}/g, '');
const LOCALES = ['en', 'fa', 'ar', 'es', 'fr', 'pt', 'ru', 'tr', 'id', 'hi', 'ur', 'zh'];

const EARN_SURFACE = [
  'src/lib/earn/opportunities.js',
  'src/components/earn/EarnLivePanel.jsx',
  'src/styles/earn-live.css'
];

test('the Earn decision layer ships, and the screen is wired to it', () => {
  for (const file of EARN_SURFACE) assert.ok(existsSync(new URL(`../${file}`, import.meta.url)), `${file} is missing`);
  const earn = read('src/pages/Earn.jsx');
  assert.match(earn, /import EarnLivePanel from '\.\.\/components\/earn\/EarnLivePanel/, 'Earn.jsx does not import the board');
  assert.match(earn, /<EarnLivePanel\s*\/>/, 'Earn.jsx does not render the board');
  /* Imported but not rendered was the exact shape of the earlier "is it live?"
     complaint: a component that exists, is bundled, and is on no screen. */
  const rendered = earn.indexOf('<EarnLivePanel />') > earn.indexOf('earn.realBody');
  assert.ok(rendered, 'the board must sit inside the real-yield tab, after its intro copy');
});

test('nothing on the Earn surface leaves our own app', () => {
  for (const file of EARN_SURFACE) {
    const src = read(file);
    const urls = src.match(/https?:\/\/[^\s'"`)]+/g) ?? [];
    assert.deepEqual(urls, [], `${file} contains an outbound URL: ${urls.join(', ')}`);
    assert.doesNotMatch(src, /window\.open\(/, `${file} opens a window — venues link out, our screens do not`);
    assert.doesNotMatch(src, /target=("|')_blank/, `${file} has a blank-target link`);
  }
});

test('the feed is read through the hook that already polls it, not a second request', () => {
  const panel = read('src/components/earn/EarnLivePanel.jsx');
  assert.match(panel, /useFarmYields/, 'the board must consume useFarmYields()');
  const code = readCode('src/components/earn/EarnLivePanel.jsx');
  assert.doesNotMatch(code, /\bfetch\(/, 'the board must not fetch on its own');
  assert.doesNotMatch(code, /yields\.llama\.fi/, 'the board must not talk to the upstream feed');
});

test('no rate is ever typed into this surface', () => {
  for (const file of EARN_SURFACE) {
    const src = readCode(file);
    /* A literal percentage in JSX/CSS would survive an empty feed and read as a
       promise. Every printed rate travels from `apy` through lib/format. */
    assert.doesNotMatch(src, /\bAPY\s*[:=]?\s*\d+(\.\d+)?\s*%/, `${file} hard-codes an APY`);
    assert.doesNotMatch(src, /\d+(\.\d+)?\s*%\s*(APY|APR)/i, `${file} prints a literal rate`);
    assert.doesNotMatch(src, /\b(?:up to|up-to|تا)\s*\d+(\.\d+)?\s*%/i, `${file} advertises a ceiling rate`);
  }
});

test('every language says the same thing, in the same shape', () => {
  const flatten = (obj, prefix = '') => {
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
      const key = prefix ? `${prefix}.${k}` : k;
      if (v && typeof v === 'object' && !Array.isArray(v)) Object.assign(out, flatten(v, key));
      else out[key] = v;
    }
    return out;
  };
  const block = (code) => {
    const dict = JSON.parse(read(`src/i18n/locales/${code}.json`));
    assert.ok(dict?.earn?.live && dict?.earn?.project, `${code} has no earn.live/earn.project block`);
    return { live: flatten(dict.earn.live), project: flatten(dict.earn.project) };
  };
  const base = block('en');
  const REQUIRED = [
    'title', 'subtitle', 'sortLabel', 'sort.trust', 'sort.rate', 'apy', 'tvl', 'spike', 'stale',
    'updatedNow', 'unavailable', 'empty', 'refresh', 'split', 'splitUnknown', 'open', 'why', 'unknown',
    'age.minute', 'age.hour', 'age.day',
    'trust.baseYield', 'trust.tvl', 'trust.realYield', 'trust.stability'
  ];
  const PROJECT = ['title', 'pick', 'amount', 'horizon', 'days', 'profit', 'real', 'total', 'caveat', 'noRate'];

  for (const key of REQUIRED) assert.ok(key in base.live, `en is missing earn.live.${key}`);
  for (const key of PROJECT) assert.ok(key in base.project, `en is missing earn.project.${key}`);

  for (const code of LOCALES) {
    const { live, project } = block(code);
    assert.deepEqual(Object.keys(live).sort(), Object.keys(base.live).sort(), `${code} live keys differ`);
    assert.deepEqual(Object.keys(project).sort(), Object.keys(base.project).sort(), `${code} project keys differ`);
    for (const [k, v] of Object.entries({ ...live, ...project })) {
      assert.equal(typeof v, 'string', `${code}: earn.${k} is not a string`);
      assert.ok(v.trim().length > 0, `${code}: earn.${k} is empty`);
      /* A translation that kept the English sentence is a placeholder, not a
         translation — except the ones that are genuinely the same word. */
      /* "—" and other letter-free strings are shared on purpose; a translation
         is only "left in English" if there is a word in it to translate. */
      const source = base.live[k] ?? base.project[k];
      /* An acronym is the same in every language — Spanish says "APY" too. */
      const hasWords = /\p{L}/u.test(source) && !/^[A-Z0-9]{2,}$/.test(source);
      /* `days` is the international "d" suffix and French really does spell
         "horizon" that way; everything else must read as its own language. */
      if (code !== 'en' && hasWords && !['days', 'horizon'].includes(k)) {
        assert.notEqual(v, base.live[k] ?? base.project[k], `${code}: earn.${k} was left in English`);
      }
    }
    /* Same placeholders, or `{{real}}` prints literally in that language. */
    for (const [k, v] of Object.entries(live)) {
      const slots = (text) => (text.match(/\{\{\s*\w+\s*\}\}/g) ?? []).map((x) => x.replace(/\s/g, '')).sort();
      assert.deepEqual(slots(v), slots(base.live[k]), `${code}: earn.live.${k} placeholders differ`);
    }
  }
});

test('every literal key the panel asks for exists in all twelve languages', () => {
  /* The parity block above pins the two blocks the panel was BUILT with. This
     one is the net under later edits: any `t('…')` added to the panel must
     resolve everywhere, because a missing key renders the key itself — a
     perfectly valid sentence as far as React is concerned. The template keys
     (`earn.live.sort.${k}`, `earn.live.age.${u}`, `earn.live.trust.${p}`,
     `invest.risk.${band}`) are covered by the parity block and the risk-pill
     test, since their value sets are enumerated there. */
  const panel = readCode('src/components/earn/EarnLivePanel.jsx');
  const keys = [...panel.matchAll(/\bt\(\s*'([a-zA-Z0-9_.]+)'/g)].map((m) => m[1]);
  assert.ok(keys.length >= 20, `expected the panel to ask for its copy explicitly (found ${keys.length})`);
  const lookup = (dict, key) => key.split('.').reduce((o, k) => (o == null ? undefined : o[k]), dict);
  for (const code of LOCALES) {
    const dict = JSON.parse(read(`src/i18n/locales/${code}.json`));
    for (const key of new Set(keys)) {
      const value = lookup(dict, key);
      assert.equal(typeof value, 'string', `${code} cannot resolve ${key}`);
      assert.ok(value.trim().length > 0, `${code}: ${key} is empty`);
    }
  }
});

test('the risk pill never prints a raw key in any language', () => {
  /* The panel borrows `invest.risk.*` — the same three labels the Invest page,
     the Earn catalogue and the rewards panel already print. Before this pin
     that namespace existed in three of the twelve languages, which meant a
     Spanish visitor read `invest.risk.high` inside a red pill on four screens.
     Borrowing a shared key is fine; borrowing one nobody finished is how a
     half-translated pill ships. */
  for (const code of LOCALES) {
    const dict = JSON.parse(read(`src/i18n/locales/${code}.json`));
    for (const band of ['low', 'medium', 'high']) {
      const value = dict?.invest?.risk?.[band];
      assert.equal(typeof value, 'string', `${code} is missing invest.risk.${band}`);
      assert.ok(value.trim().length > 0, `${code}: invest.risk.${band} is empty`);
    }
  }
  /* And the panel must not hard-code an English label beside them. */
  const panel = readCode('src/components/earn/EarnLivePanel.jsx');
  assert.doesNotMatch(panel, /['"`](Low|Medium|High) risk['"`]/, 'the panel prints an English risk label');
  assert.match(panel, /invest\.risk\.\$\{row\.risk\}/, 'the pill must come from the dictionary');
});

test('one swap-URL builder, and it only builds in-app paths', () => {
  const yields = read('src/lib/yields.js');
  assert.match(yields, /export function swapPathForRoute\(route\)/, 'swapPathForRoute is missing from lib/yields');
  const body = yields.slice(yields.indexOf('export function swapPathForRoute'));
  assert.match(body.slice(0, 900), /return `\/swap\?\$\{query\.toString\(\)\}`;/, 'the EVM path must be a #/ route');
  assert.match(body.slice(0, 900), /return `\/solana\?\$\{query\.toString\(\)\}`;/, 'the Solana path must be a #/ route');
  /* Farm used to build this query inline; a second copy is how the two screens
     start disagreeing about a leg. */
  assert.match(read('src/pages/Farm.jsx'), /swapPathForRoute\(route\)/, 'Farm must use the shared builder');
  assert.match(read('src/lib/earn/opportunities.js'), /swapPathForRoute\(investRoute\(pool\)\)/, 'Earn must use the shared builder');
});

test('the panel costs nothing at first paint', () => {
  const panel = read('src/components/earn/EarnLivePanel.jsx');
  assert.match(panel, /import '\.\.\/\.\.\/styles\/earn-live\.css'/, 'the stylesheet is not owned by the lazy chunk');
  assert.doesNotMatch(read('src/index.css'), /earn-live\.css/, 'the stylesheet leaked into the global bundle');
  const css = readCode('src/styles/earn-live.css');
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b/, 'hex colours belong to the token layer, not a feature sheet');
  assert.doesNotMatch(css, /backdrop-filter/, 'no new blur on a board that can hold six cards');
  assert.doesNotMatch(css, /@import/, 'no nested import in a lazy chunk');
  assert.doesNotMatch(css, /url\(/, 'no external asset in the lazy chunk');
});

test('the shell cache is bumped whenever this section changes', () => {
  /* Same rule as every other UI change: a new chunk is invisible until the
     service worker stops serving the old shell. The pair is pinned. */
  const sw = read('public/sw.js');
  const probe = read('test/stale-chunk-loop-probe.jsx');
  const shell = sw.match(/const SHELL = 'fbt-shell-(v\d+)'/);
  assert.ok(shell, 'public/sw.js has no SHELL constant');
  assert.match(probe, new RegExp(`fbt-shell-${shell[1]}`), `test/stale-chunk-loop-probe.jsx must assert ${shell[1]}`);
  const [, version] = shell;
  assert.ok(Number(version.slice(1)) >= 38, `the Earn board needs the shell bumped past v37 (found ${version})`);
});
