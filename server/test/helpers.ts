import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAnalyticsService, type AnalyticsService } from '../src/analytics/index.js';
import { createApp } from '../src/app.js';
import { openDb, type Db } from '../src/db/client.js';
import { openReadOnlyDb } from '../src/db/readonly.js';
import { seedIfEmpty } from '../src/db/seed/index.js';
import { createIntentEngine, createProvider, loadSemanticContext, type IntentEngine, type IntentProvider } from '../src/semantic/index.js';
import { createStubAnalyst } from '../src/services/analyst.js';

export interface TestContext {
  db: Db;
  readonlyDb: Db;
  engine: IntentEngine;
  analytics: AnalyticsService;
  app: ReturnType<typeof createApp>;
  cleanup(): void;
}

/** Seeded, file-backed DB (read-only analytics needs a real file) plus a fully wired app. */
export function createTestContext(
  opts: { provider?: IntentProvider; fallback?: IntentProvider; maxRows?: number } = {},
): TestContext {
  const dir = mkdtempSync(join(tmpdir(), 'cda-test-'));
  const db = openDb(join(dir, 'test.db'));
  seedIfEmpty(db);
  const readonlyDb = openReadOnlyDb(join(dir, 'test.db'));
  const engine = createIntentEngine(opts.provider ?? createProvider('mock'), loadSemanticContext(db), opts.fallback ? { fallback: opts.fallback } : {});
  const analytics = createAnalyticsService({ engine, db: readonlyDb, ...(opts.maxRows ? { maxRows: opts.maxRows } : {}) });
  const app = createApp({ db, analyst: createStubAnalyst(db), intents: engine, analytics });
  return {
    db, readonlyDb, engine, analytics, app,
    cleanup() {
      if (readonlyDb.isOpen) readonlyDb.close();
      db.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
