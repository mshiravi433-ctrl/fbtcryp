/** Node volume only. Never imported by the serverless entry. */
import { createIntentAiPersistence } from './intentAiPersistence.js';
import { configureIntentAiPersistence } from './intentAiPersistenceRuntime.js';
export const intentAiPersistence = process.env.INTENT_AI_DB
  ? createIntentAiPersistence({ path: process.env.INTENT_AI_DB }) : null;
if (intentAiPersistence) configureIntentAiPersistence(intentAiPersistence);
