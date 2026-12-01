/**
 * IS THE PHASE ACTUALLY WIRED TO THE AI? (2026-11-12)
 * ===========================================================================
 *
 * The runtime probe answers a WEAK question: "do this phase's files exist
 * and is its provider env var set?" That is a statement about the
 * repository, not about the running application.
 *
 * A phase can pass that probe and still be unreachable: no route calls it,
 * no module imports it, and nobody can ask it anything. The registry's
 * "implemented" flag has the same weakness — it is a fact about FILES.
 *
 * This harness measures the STRONGER question:
 *
 *   · which phase modules are actually IMPORTED by a live server module?
 *   · which phase modules are reachable from a mounted ROUTE?
 *   · which of those routes reach a REASONING module (the AI), as opposed
 *     to only computing?
 *
 * The unit is the IMPORT GRAPH, because that is what the serverless
 * platform actually pays for: a module nobody imports costs nothing, and a
 * module the server imports on every cold start costs the import CPU on
 * every invocation.
 *
 * Usage:
 *   node scripts/measure-phase-wiring.mjs
 *   node scripts/measure-phase-wiring.mjs --json
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const AS_JSON = process.argv.includes('--json');
const ROOT = fileURLToPath(new URL('../', import.meta.url));

/**
 * Modules that make something REASONING rather than merely computed.
 *
 * ─── `server/ai.js` WAS MISSING, AND IT MADE THE NUMBER WRONG ──────────────
 * The marker set used to start at the transport (`aiGateway.js`): a route that
 * built its own prompt and called the model through `server/ai.js` was counted
 * as having "no reasoning module", because the module that does the reasoning
 * was not on the list. `POST /api/ai/brief` was reported dark while it was in
 * fact calling `generateMarketBrief()` → provider on every uncached request.
 *
 * A measurement that under-reports is as damaging as one that flatters: it
 * sends the upgrade work at routes that are already wired and hides the ones
 * that are not. `server/ai.js` is the prompt layer — it decides what the model
 * is told — so it belongs here. Numbers measured before this correction are
 * not comparable to numbers measured after it, and the snapshot records the
 * difference rather than quietly restating history.
 */
/*
 * `server/ai/dataRead.js` joined this list in the pass that WIRED six routes to
 * it (forecast ×3, scenario ×2, notification status). That is the one direction
 * a coverage metric must never move by itself, so the addition is pinned by
 * test/ai-data-read.test.mjs: the layer is only a reasoning module while its
 * output changes with its input. If it ever degrades into fixed prose, that
 * probe fails and this marker becomes a lie on the same day.
 */
const REASONING_MARKERS = [
  'server/ai.js',
  'server/ai/dataRead.js',
  'server/aiGateway.js',
  'server/aiCollaboration.js',
  'server/aiInternalReasoner.js',
  'server/aiOrchestrator.js',
  'server/ci/brain.js',
  'src/lib/central/intent.js',
  'src/lib/intent-ai/os/knowledgeCenter.js',
  'src/lib/neuromorphic'
];

/*
 * ─── `includes('ai')` COUNTED EVERY FILE WITH "ai" IN ITS PATH ─────────────
 * The reasoning check used to be `importer.includes(basename)`, so the marker
 * `server/ai.js` matched `server/aiIntentOS.js`, `server/intentMonitoring.js`,
 * `server/brain/index.js` and `server/futures/intentAdapter.js` — the two letters
 * "ai" are in most of this codebase. Two phases ("upgrade6-stateful-os",
 * "upgrade7-deep-intelligence") were reported as reaching a reasoning module on
 * that basis alone, and four phases were inflated in total.
 *
 * A marker now matches its FILE, or a directory it names. Nothing looser, in
 * either direction: a phase is connected to the AI when a reasoning module
 * imports it, not when a path happens to contain the same letters.
 */
const isReasoningModule = (file) => REASONING_MARKERS.some((marker) => {
  const clean = marker.replace(/\.js$/, '');
  return file === marker || file === clean || file.startsWith(`${clean}/`);
});



/** The routes that serve the AI. A phase that only these reach is dark. */
const AI_ROUTE_MARKERS = [
  '/api/ai/', '/api/brain/', '/api/ask', '/api/brief', '/api/outlook',
  '/api/cron/', '/api/scenario/', '/api/forecast', '/api/lab/'
];

const { SPEC_PHASES } = await import('../server/intentSpecPhases.js');

/*
 * ─── WHAT COUNTS AS A MODULE, AND WHY JSX IS IN THE LIST ────────────────────
 * The walker used to collect `.js` and `.mjs` ONLY. Six phases therefore
 * measured as "imported by nothing at all", including five whose only source is
 * `src/pages/IntentOS.jsx` — a page the router mounts, with the phase's code
 * inside it. `src/lib/intent-ai/taughtMemory.js` is imported by
 * `src/components/IntentAIPanel.jsx`, also invisible.
 *
 * A coverage number that cannot see `.jsx` reports the app's own pages as dead
 * code, which is the worse direction: it sends the upgrade work at phases that
 * are already wired and calls real debt invisible. CSS is included because a
 * phase whose evidence is a stylesheet (`layout-spacing-system`) is used when a
 * module imports that stylesheet.
 */
const SCANNED_EXTENSIONS = /\.(m?js|jsx|ts|tsx|css)$/;

/* ── the server module graph ──────────────────────────────────────────── */
function walk(dir, out = []) {
  let entries = [];
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (['node_modules', '.git', 'dist', 'coverage', '.next'].includes(entry.name)) continue;
      walk(full, out);
    } else if (SCANNED_EXTENSIONS.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

const serverFiles = [
  ...walk(join(ROOT, 'server')),
  ...walk(join(ROOT, 'src'))
];

/*
 * ─── IMPORTED BY WHOM? — RESOLVED, NOT GUESSED ─────────────────────────────
 * Three generations of this function each got the same question wrong in a
 * different direction:
 *
 *   1. "basename appears anywhere in the file" — matched comments and strings;
 *      six phases were called connected that no route had ever touched.
 *   2. "from '…/base.js'" — blind to `.jsx`. Six phases measured as dead code
 *      while their only source was `src/pages/IntentOS.jsx`, a page the router
 *      mounts; `taughtMemory.js` looked dead while `IntentAIPanel.jsx` imported
 *      it on every render.
 *   3. "from '…/base.(js|jsx|…)'" — the separator was optional, so the string
 *      `'./aiIntentOS.js'` matched the phase whose source is
 *      `src/pages/IntentOS.jsx`, and nine client-only phases were reported "on
 *      the backend path" the moment `.jsx` joined the list.
 *
 * Each fix traded one false claim for another because all three were matching
 * TEXT. This one resolves: every import specifier is parsed once, and a file
 * counts as an importer only when the specifier it actually wrote resolves to
 * the target file — extensionless (`import('./pages/IntentOS')`), extensioned,
 * directory-relative, with or without a trailing `.js`.
 *
 * It is also the faster shape: one pass over the graph instead of one regex per
 * phase per file.
 */
const IMPORT_SPEC = /(?:\bfrom\s*['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]\s*\)|^\s*import\s*['"]([^'"]+)['"])/gm;
const RESOLVE_EXTENSIONS = ['.js', '.jsx', '.mjs', '.ts', '.tsx', '.css'];

/** Repo-relative POSIX path for a scanned file. */
const relOf = (file) => relative(ROOT, file).split('\\').join('/');

/** Specifiers written by one file (deduped). */
function specifiersOf(text) {
  const out = new Set();
  IMPORT_SPEC.lastIndex = 0;
  let m;
  while ((m = IMPORT_SPEC.exec(text))) {
    const spec = m[1] || m[2] || m[3];
    if (spec && spec.startsWith('.')) out.add(spec);
  }
  return [...out];
}

/** Resolve a relative specifier written by `fromRel` to a repo-relative file. */
function resolveSpecifier(fromRel, spec) {
  const baseDir = fromRel.includes('/') ? fromRel.slice(0, fromRel.lastIndexOf('/')) : '.';
  const joined = `${baseDir}/${spec}`;
  const parts = [];
  for (const seg of joined.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') parts.pop();
    else parts.push(seg);
  }
  const resolved = parts.join('/');
  const candidates = [resolved];
  for (const ext of RESOLVE_EXTENSIONS) candidates.push(`${resolved}${ext}`);
  for (const ext of RESOLVE_EXTENSIONS) candidates.push(`${resolved}/index${ext}`);
  /* The repo imports with and without a trailing `.js` for the same file. */
  const stripJs = resolved.replace(/\.js$/, '');
  if (stripJs !== resolved) {
    candidates.push(stripJs);
    for (const ext of RESOLVE_EXTENSIONS) candidates.push(`${stripJs}${ext}`);
  }
  return candidates;
}

/** Every scanned file, repo-relative. */
const REACHED_FILES = new Set(serverFiles.map(relOf));

/** target repo-relative path → the set of files that import it. */
const IMPORTERS = new Map();
/** source repo-relative path → every repo-relative file it imports. */
const EDGES = new Map();
for (const file of serverFiles) {
  const fromRel = relOf(file);
  let text = '';
  try { text = readFileSync(file, 'utf8'); } catch { continue; }
  const targets = new Set();
  for (const spec of specifiersOf(text)) {
    for (const candidate of resolveSpecifier(fromRel, spec)) {
      if (!IMPORTERS.has(candidate)) IMPORTERS.set(candidate, new Set());
      IMPORTERS.get(candidate).add(fromRel);
      targets.add(candidate);
    }
  }
  EDGES.set(fromRel, targets);
}

/*
 * ─── WHAT THE BROWSER ACTUALLY LOADS ───────────────────────────────────────
 * `src/lib/intent-ai/index.js` re-exports 89 phase modules. For the BACKEND
 * claim that is nothing — a barrel proves a module can load, not that a request
 * touches it. But for the CLIENT it is different: `src/App.jsx` mounts
 * `src/pages/IntentOS.jsx`, which imports that barrel, so the browser does pull
 * every one of those modules into the page's graph.
 *
 * Both statements are true and they are not the same statement. So the report
 * carries both:
 *
 *   · onClientPath    — imported by a module the app entry actually reaches;
 *   · barrelReachable — only the barrel imports it, and the barrel is on that
 *                       client path: LOADABLE, nothing proves it is CALLED.
 *
 * Calling the second group "connected to the AI" would be the flattering lie;
 * calling it "dead code" would be the other one. It gets its own name.
 */
/*
 * ─── REACHING THE AI IS A PATH, NOT A WORD ─────────────────────────────────
 * Two generations of the "does this phase reach the AI" test were name tests:
 *
 *   · `f.includes(markerBasename)` — the marker `src/lib/central/intent.js` has
 *     the basename `intent`, so EVERY `server/intent*.js` file counted as a
 *     reasoning module: `intentMonitor`, `intentBridgeQuote`,
 *     `intentOperationalEvidence`… 50 of the 77 phases reported as "connected to
 *     the AI" were connected to a *name*.
 *   · exact file matching — correct but too narrow at the other end: a phase
 *     imported by `server/aiIntentOS.js` is on a path that reaches the model
 *     through `aiOrchestrator`, and a file-equality test cannot see that.
 *
 * The truth is the import graph, so the measure is now the graph: walk the
 * reverse edges from every reasoning module upwards, and a phase is connected
 * when an importer of it is on that walk. `server/intentMonitor.js` no longer
 * counts unless something it imports literally reaches a reasoning module.
 */
const REACHES_REASONING = (() => {
  const reached = new Set();
  const queue = [...REACHED_FILES].filter(isReasoningModule);
  for (const file of queue) reached.add(file);
  while (queue.length) {
    const file = queue.pop();
    for (const importer of IMPORTERS.get(file) || []) {
      if (reached.has(importer)) continue;
      reached.add(importer);
      queue.push(importer);
    }
  }
  return reached;
})();

const ENTRY = 'src/App.jsx';
const CLIENT_REACH = new Set();
(() => {
  const queue = [ENTRY];
  while (queue.length) {
    const file = queue.pop();
    if (CLIENT_REACH.has(file)) continue;
    CLIENT_REACH.add(file);
    for (const target of EDGES.get(file) || []) {
      if (target.startsWith('src/') && !CLIENT_REACH.has(target)) queue.push(target);
    }
  }
})();

/** Which files IMPORT a given module path. Exact resolution, no basenames. */
function importedBy(target) {
  const rel = target.split('\\').join('/').replace(/^\.\//, '');
  const hits = new Set();
  for (const candidate of [rel, ...RESOLVE_EXTENSIONS.map((ext) => `${rel}${ext}`), rel.replace(/\.js$/, '')]) {
    for (const importer of IMPORTERS.get(candidate) || []) {
      if (importer !== rel) hits.add(importer);
    }
  }
  return [...hits];
}

/** Which ROUTES mention this module or its exported names? */
function reachableFromRoutes(target) {
  const base = target.split('/').pop().replace(/\.(m?js)$/, '');
  const hits = new Set();
  for (const file of serverFiles) {
    const rel = relative(ROOT, file);
    if (!rel.startsWith('server/')) continue;
    let text = '';
    try { text = readFileSync(file, 'utf8'); } catch { continue; }
    if (!/app\.(get|post|put|patch|delete|all|use)\(/.test(text)) continue;
    if (text.includes(base)) hits.add(rel);
  }
  return [...hits];
}

/* ── the AI surface ───────────────────────────────────────────────────── */
const appFile = readFileSync(join(ROOT, 'server/app.js'), 'utf8');
const routeLines = appFile.split('\n');
const routes = [];
for (let i = 0; i < routeLines.length; i += 1) {
  const m = routeLines[i].match(/app\.(get|post|put|patch|delete|all)\(\s*['"`]([^'"`]+)['"`]/);
  if (m) routes.push({ method: m[1].toUpperCase(), path: m[2], line: i + 1 });
}
const aiRoutes = routes.filter((r) => AI_ROUTE_MARKERS.some((marker) => r.path.includes(marker)));

/* Where every registered route begins, so a handler window can end at the next
   one instead of running through it. */
const ROUTE_STARTS = [...new Set(routes.map((r) => r.line))].sort((a, b) => a - b);

/*
 * WHICH EXPORTED NAMES A REASONING MODULE ACTUALLY OFFERS.
 *
 * The route check below used to search the handler window for the module's
 * BASENAME. That works for `aiGateway` and `aiOrchestrator`, which are words
 * that only appear when the module is used — and it breaks completely for
 * `server/ai.js`, whose basename is `ai`: the two letters "ai" are inside
 * `aiConfigured`, `AI_NOT_CONFIGURED`, `main`, `detail`, `available`… every
 * handler matched, and the corrected marker set reported 20 of 20 AI routes
 * "connected" — the flattering direction, from a bug.
 *
 * So a route counts as reaching a module only when its handler window CALLS
 * one of the names that module exports. `generateMarketBrief(` is evidence;
 * `ai` is not.
 */
const EXPORT_NAMES = new Map();
function markerExports(marker) {
  if (EXPORT_NAMES.has(marker)) return EXPORT_NAMES.get(marker);
  let text = '';
  try { text = readFileSync(join(ROOT, marker), 'utf8'); } catch { /* directory marker */ }
  const names = new Set();
  const re = /export\s+(?:async\s+)?(?:function|const|let)\s+([A-Za-z_$][\w$]*)/g;
  let m;
  while ((m = re.exec(text))) names.add(m[1]);
  /*
   * A directory marker (`src/lib/neuromorphic`) has no single file to parse;
   * its members are imported by path, so the basename is the evidence and the
   * basename there is not a common word.
   */
  if (!names.size) names.add(marker.split('/').pop().replace(/\.js$/, ''));
  EXPORT_NAMES.set(marker, [...names].filter((n) => n.length > 3));
  return EXPORT_NAMES.get(marker);
}

/* Which AI route handler bodies reach a reasoning module? A route whose
   handler never calls into one is not connected to the AI. */
function routeTouchesReasoning(route) {
  /*
   * The window ENDS at the next route registration, not at a fixed 40 lines.
   *
   * A fixed window bled across handler boundaries: `/api/cron/scenario-evidence`
   * is followed a few lines later by `/api/scenario/history`, so the evidence
   * job inherited the history route's reasoning call and was reported "wired"
   * without having a single line of reasoning in its own body. The 40-line cap
   * stays as an upper bound; the next route is the real one.
   */
  const nextStart = ROUTE_STARTS.find((line) => line > route.line) || route.line + 41;
  const end = Math.min(route.line + 40, nextStart - 1);
  const window = routeLines.slice(route.line - 1, Math.max(route.line, end)).join('\n');
  return REASONING_MARKERS.filter((marker) =>
    markerExports(marker).some((name) => new RegExp(`\\b${name}\\b`).test(window)));
}

/* ── the report ───────────────────────────────────────────────────────── */
const rows = SPEC_PHASES.map((phase) => {
  const importers = new Set();
  const routeFiles = new Set();
  for (const src of phase.source) {
    for (const hit of importedBy(src)) importers.add(hit);
    for (const hit of reachableFromRoutes(src)) routeFiles.add(hit);
  }
  /* A phase is CONNECTED when some live server module imports it, and a
     route file is among the importers (or the importer is a route module
     that the app mounts). */
  const connected = importers.size > 0;
  const inRoute = [...importers].some((f) => f.startsWith('server/app.js') || f.startsWith('server/ci/api.js'));
  /*
   * THE ENTRY-POINT TRAP
   * -------------------
   * `src/lib/intent-ai/index.js` re-exports every phase module. So a phase
   * imported ONLY by the entry point is imported by a barrel file that
   * nothing on the request path may ever use — the phase is "reachable"
   * in the way a book on a shelf is reachable.
   *
   * So the importers are SPLIT:
   *
   *   · BARREL importers  — the entry point and similar re-export files.
   *     They prove the module LOADS, nothing more.
   *   · LIVE importers    — a server module that a mounted route uses.
   *     These prove the phase is actually ON the request path.
   *
   * Only the second group counts as connected.
   */
  const BARREL_FILES = new Set([
    'src/lib/intent-ai/index.js',
    'src/lib/central/index.js'
  ]);
  const liveImporters = [...importers].filter((f) => !BARREL_FILES.has(f));
  /*
   * `importers` is a Set. `importers.length` is `undefined`, so this line was
   * `undefined > 0` — false for every phase ever measured. The bucket that says
   * "this module LOADS but is on no request path" reported ZERO while 89 phases
   * were sitting in it. A phase that is only re-exported by the barrel is not
   * wired, and the report has to be able to say so.
   */
  const barrelOnly = liveImporters.length === 0 && importers.size > 0;

  /* Is the phase on a path that reaches the AI? The importer must be a
     server module that is itself imported by a route file. */
  const routeImporters = liveImporters.filter((f) => f.startsWith('server/'));
  /* A client importer only counts when the browser really loads it. */
  const clientImporters = liveImporters.filter((f) => f.startsWith('src/') && CLIENT_REACH.has(f));
  /* The same exact-marker test, on the client path: a page that imports a phase
     from `src/lib/central/intent.js` is reasoning in the browser, which is a
     weaker claim than the backend one but not the same as "connected". */
  const clientReasoning = clientImporters.some((f) => isReasoningModule(f) || REACHES_REASONING.has(f));
  const onClientPath = clientImporters.length > 0;
  /* Barrel-only, but the barrel itself is in the page's graph: loadable. */
  const barrelReachable = barrelOnly && [...importers].some((f) => CLIENT_REACH.has(f));
  const reasoningImports = routeImporters.filter((f) => isReasoningModule(f) || REACHES_REASONING.has(f));

  return {
    phase: phase.phase,
    id: phase.id,
    connected,
    barrelOnly,
    inRoute,
    importers: [...importers].slice(0, 6),
    importerCount: importers.size,
    liveImporters: liveImporters.slice(0, 6),
    liveImporterCount: liveImporters.length,
    clientImporterCount: clientImporters.length,
    clientImporters: clientImporters.slice(0, 4),
    onClientPath,
    clientReasoning,
    barrelReachable,
    routeImporters: routeImporters.slice(0, 4),
    routeFiles: [...routeFiles].slice(0, 4),
    reasoningImports: reasoningImports.slice(0, 4),
    connectedToAI: reasoningImports.length > 0
  };
});

const summary = {
  schema: 'fbt.phase-wiring.v1',
  measuredAt: new Date().toISOString(),
  server: {
    modulesScanned: serverFiles.length,
    routesFound: routes.length,
    aiRoutes: aiRoutes.length
  },
  aiRoutes: aiRoutes.map((r) => ({
    path: r.path,
    method: r.method,
    reasoning: routeTouchesReasoning(r)
  })),
  counts: {
    phases: rows.length,
    /* imported by ANY live module (including the barrel) */
    imported: rows.filter((r) => r.connected).length,
    /* imported ONLY by a barrel — loads, but is on no request path */
    barrelOnly: rows.filter((r) => r.barrelOnly).length,
    /* imported by a live NON-barrel module — the phase is on a real path */
    live: rows.filter((r) => r.liveImporterCount > 0).length,
    /* imported by a SERVER module — the phase is on the backend path */
    onBackend: rows.filter((r) => r.routeImporters.length > 0).length,
    /* AND that server module reaches a reasoning module — the AI */
    connectedToAI: rows.filter((r) => r.connectedToAI).length,
    /* imported by nothing at all */
    dark: rows.filter((r) => !r.connected).length,
    /* imported by a module the app entry reaches — wired in the BROWSER */
    onClient: rows.filter((r) => r.onClientPath).length,
    /* only the barrel imports it, and the barrel IS on the client path:
       loadable, with nothing proving it is called */
    barrelReachable: rows.filter((r) => r.barrelReachable).length,
    /* reach a reasoning module on the CLIENT path (the browser reasons) */
    connectedToAIOnClient: rows.filter((r) => r.clientReasoning).length
  },
  rows
};

if (AS_JSON) {
  console.log(JSON.stringify(summary, null, 2));
} else {
  console.log('\nPHASE WIRING — measured against the real import graph\n');
  console.log(`  server modules scanned     ${summary.server.modulesScanned}`);
  console.log(`  routes found               ${summary.server.routesFound}`);
  console.log(`  AI-serving routes          ${summary.server.aiRoutes}`);
  console.log('');
  console.log('PHASES');
  console.log(`  total                          ${summary.counts.phases}`);
  console.log(`  imported by SOMETHING           ${summary.counts.imported}`);
  console.log(`  imported ONLY by a barrel       ${summary.counts.barrelOnly}   ← loads, on no request path`);
  console.log(`  imported by a live module       ${summary.counts.live}`);
  console.log(`  on the BACKEND path             ${summary.counts.onBackend}`);
  console.log(`  reaching a REASONING module     ${summary.counts.connectedToAI}   ← connected to the AI`);
  console.log(`  imported by nothing at all      ${summary.counts.dark}`);
  console.log('');
  console.log('THE AI ROUTES — and whether each one reaches a reasoning module');
  for (const r of summary.aiRoutes) {
    console.log(`  ${(r.method + ' ' + r.path).padEnd(42)} ${r.reasoning.length ? r.reasoning.join(', ') : '— (no reasoning module)'}`);
  }
  console.log('');
  console.log('PHASES CONNECTED TO THE AI');
  for (const r of rows.filter((x) => x.connectedToAI)) {
    console.log(`  ${String(r.phase).padStart(4)}  ${r.id.padEnd(42)} ${r.reasoningImports.join(', ')}`);
  }
}
