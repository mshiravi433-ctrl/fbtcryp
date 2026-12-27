#!/usr/bin/env node
/** Versioned offline release gate. No provider, training or model self-grader. */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { evaluateResponseContract } from '../server/aiResponseContractEvaluation.js';
const corpus = JSON.parse(readFileSync(new URL('../test/fixtures/ai-response-contract-v1.json', import.meta.url), 'utf8'));
const report = evaluateResponseContract(corpus);
mkdirSync('.scratch/ai-release', { recursive: true });
writeFileSync('.scratch/ai-release/response-contract.json', JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
if (!report.gatePassed) process.exitCode = 1;
