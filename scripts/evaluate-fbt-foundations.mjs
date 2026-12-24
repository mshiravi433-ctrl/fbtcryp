#!/usr/bin/env node
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { answerFoundationQuestion } from '../server/fbtFoundationTutor.js';
import { evaluateFoundationCorpus } from '../src/lib/intent-ai/evaluation/foundationBenchmark.js';
const corpus = JSON.parse(readFileSync(new URL('../test/fixtures/fbt-foundations-evaluation-v1.json', import.meta.url), 'utf8'));
const report = evaluateFoundationCorpus(corpus, answerFoundationQuestion);
mkdirSync('.scratch/base-intelligence', { recursive: true });
writeFileSync('.scratch/base-intelligence/foundations-report.json', JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
if (!report.gatePassed) process.exitCode = 1;
