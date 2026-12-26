#!/usr/bin/env node
/** Offline CPU-only fit. Intentionally never reads evaluation fixtures. */
import { readFileSync, writeFileSync } from 'node:fs';
import { fitFoundationModel } from '../server/fbtFoundationsModel.js';
const source = new URL('../training/fbt-foundations-v1.json', import.meta.url);
const target = new URL('../server/models/fbt-foundations-v1.json', import.meta.url);
const model = fitFoundationModel(JSON.parse(readFileSync(source, 'utf8')));
writeFileSync(target, JSON.stringify(model) + '\n');
console.log(JSON.stringify({ version: model.version, examples: model.trainingExamples, features: Object.keys(model.idf).length, externalCalls: 0 }));
