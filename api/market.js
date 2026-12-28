/** Public read-only market function. This entry must never import app.js.
 * Vercel routes only the explicit public read allowlist here. Financial,
 * private, AI, webhook and cron paths continue to use api/index.js. */
import 'dotenv/config';
import '../server/coldStart.js';
import { markColdStart } from '../server/cpuMeter.js';
import { createMarketReadApp } from '../server/marketReadApp.js';

const app = createMarketReadApp();
markColdStart();
export default app;
