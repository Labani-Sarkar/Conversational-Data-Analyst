import { rmSync } from 'node:fs';
import { loadConfig } from '../config.js';
import { openDb } from './client.js';
import { seedIfEmpty } from './seed/index.js';
import { runIntegrityChecks, tableCounts } from './verify.js';

const command = process.argv[2];
const config = loadConfig();

if (command === 'reset') {
  if (config.NODE_ENV === 'production') throw new Error('Refusing to reset the database in production');
  if (config.DATABASE_PATH !== ':memory:') {
    for (const suffix of ['', '-wal', '-shm']) rmSync(`${config.DATABASE_PATH}${suffix}`, { force: true });
  }
} else if (command !== 'verify') {
  console.error('Usage: cli.ts <reset|verify>');
  process.exit(2);
}

const db = openDb(config.DATABASE_PATH);
if (command === 'reset' && seedIfEmpty(db)) console.log(`[db] reset and seeded ${config.DATABASE_PATH}`);

console.table(tableCounts(db));
const results = runIntegrityChecks(db);
for (const r of results) console.log(`${r.violations === 0 ? '✓' : '✗'} ${r.name}${r.violations ? ` (${r.violations})` : ''}`);
db.close();

const failed = results.filter((r) => r.violations > 0).length;
if (failed > 0) {
  console.error(`[db] ${failed} integrity check(s) failed`);
  process.exit(1);
}
console.log('[db] all integrity checks passed');
