#!/usr/bin/env node
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { runPredictiveReplay } from './lib/predictiveReplay.mjs';
const args = process.argv.slice(2);
if (args.length && (args.length !== 2 || args[0] !== '--output')) throw new Error('Usage: node scripts/run-fbt-predictive-benchmark.mjs [--output path.json]');
const output = resolve(args[1] || '.scratch/predictive-phase3/replay-report.json');
const corpus = JSON.parse(readFileSync(new URL('../test/fixtures/fbt-predictive-v1.json', import.meta.url), 'utf8'));
const report = runPredictiveReplay(corpus);
mkdirSync(dirname(output), { recursive: true }); writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ corpusVersion: report.corpusVersion, synthetic: true, gatePassed: report.gatePassed,
  cases: report.cases.length, registered: report.predictive.registered, evaluated: report.predictive.evaluated,
  expired: report.predictive.expired, metrics: report.predictive.metrics, measuresMarketSkill: false }, null, 2));
if (!report.gatePassed) process.exitCode = 1;
