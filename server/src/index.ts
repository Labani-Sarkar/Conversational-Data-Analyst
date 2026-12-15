import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { openDb } from './db/client.js';
import { seedIfEmpty } from './db/seed/index.js';
import { createIntentEngine, createProvider, loadSemanticContext } from './semantic/index.js';
import { createStubAnalyst } from './services/analyst.js';

const config = loadConfig();
const db = openDb(config.DATABASE_PATH);
if (config.SEED_ON_START && seedIfEmpty(db)) console.log('[db] seeded demo data');

const intents = createIntentEngine(createProvider(config.INTENT_PROVIDER), loadSemanticContext(db));
const app = createApp({ db, analyst: createStubAnalyst(db), intents });
const server = app.listen(config.PORT, () => {
  console.log(`[server] listening on http://localhost:${config.PORT} (${config.NODE_ENV})`);
});

function shutdown(signal: string): void {
  console.log(`[server] ${signal} received, shutting down`);
  server.close(() => {
    db.close();
    process.exit(0);
  });
  // Keep-alive sockets (e.g. from the Next.js proxy) would otherwise hold close() open.
  server.closeIdleConnections();
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
