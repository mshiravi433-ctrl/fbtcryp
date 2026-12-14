#!/usr/bin/env node
/** Reproducible, offline phase-2 gate. Never calls external providers. */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluateCognitiveCorpus } from '../src/lib/intent-ai/evaluation/cognitiveBenchmark.js';

const args = process.argv.slice(2);
let output = resolve('.scratch/brain-phases/cognitive-report.json');
if (args.length) {
  if (args.length !== 2 || args[0] !== '--output' || !args[1]) throw new Error('Usage: node scripts/run-fbt-cognitive-benchmark.mjs [--output path.json]');
  output = resolve(args[1]);
}
const corpus = JSON.parse(readFileSync(fileURLToPath(new URL('../test/fixtures/fbt-cognitive-v1.json', import.meta.url)), 'utf8'));
const report = evaluateCognitiveCorpus(corpus);
mkdirSync(dirname(output), { recursive: true }); writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ corpusVersion: report.corpusVersion, scope: report.scope, total: report.total,
  passed: report.passed, failed: report.failed, groups: report.groups, gatePassed: report.gatePassed,
  liveModelQualityMeasured: false }, null, 2));
if (!report.gatePassed) process.exitCode = 1;
