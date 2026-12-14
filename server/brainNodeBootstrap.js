/** Node-only bootstrap, evaluated before app.js. Never imported by api/index.js.
 * One writer on a persistent volume is required for snapshot consistency.
 */
import { resolve } from 'node:path';
import { createBrainPersistence } from './brainPersistence.js';
import { configureBrainPersistence } from './brainSnapshotRuntime.js';

export const brainPersistence = createBrainPersistence({
  path: process.env.FBT_BRAIN_DB || resolve(process.cwd(), 'data/fbt-brain/state.sqlite')
});
configureBrainPersistence(brainPersistence);
