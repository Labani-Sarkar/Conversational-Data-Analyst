import { createAnalyticsService } from './analytics/index.js';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { openDb } from './db/client.js';
import { openReadOnlyDb } from './db/readonly.js';
import { seedIfEmpty } from './db/seed/index.js';
import { configureIntentEngine, loadSemanticContext } from './semantic/index.js';
import { createStubAnalyst } from './services/analyst.js';

const config = loadConfig();
const db = openDb(config.DATABASE_PATH);
if (config.SEED_ON_START && seedIfEmpty(db)) console.log('[db] seeded demo data');

const intents = configureIntentEngine(config, loadSemanticContext(db));
console.log(`[intent] provider: ${intents.provider}`);
// Analytics runs on its own read-only connection, opened after migrations/seeding.
const analyticsDb = openReadOnlyDb(config.DATABASE_PATH);
const analytics = createAnalyticsService({ engine: intents, db: analyticsDb, maxRows: config.ANALYTICS_MAX_ROWS });
const app = createApp({
  db, analyst: createStubAnalyst(db), intents, analytics,
  security: { apiToken: config.API_AUTH_TOKEN, rateLimitPerMinute: config.RATE_LIMIT_PER_MINUTE },
});
if (!config.API_AUTH_TOKEN) console.warn('[server] API_AUTH_TOKEN is not set: data routes are unauthenticated (development only).');
const server = app.listen(config.PORT, config.HOST, () => {
  console.log(`[server] listening on http://${config.HOST}:${config.PORT} (${config.NODE_ENV})`);
});

function shutdown(signal: string): void {
  console.log(`[server] ${signal} received, shutting down`);
  server.close(() => {
    analyticsDb.close();
    db.close();
    process.exit(0);
  });
  // Keep-alive sockets (e.g. from the Next.js proxy) would otherwise hold close() open.
  server.closeIdleConnections();
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
