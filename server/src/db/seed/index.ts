import type { SQLInputValue } from 'node:sqlite';
import type { Db } from '../client.js';
import { generateDataset, DEFAULT_SEED, type Dataset } from './generate.js';

export { generateDataset, DEFAULT_SEED, type Dataset };

type Table = 'branches' | 'customers' | 'applications' | 'transactions';

function insertRows(db: Db, table: Table, rows: readonly Record<string, SQLInputValue>[]): void {
  const first = rows[0];
  if (!first) return;
  const columns = Object.keys(first);
  const stmt = db.prepare(
    `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
  );
  for (const row of rows) stmt.run(...columns.map((c) => row[c] ?? null));
}

/** Insert a dataset atomically, parents before children. */
export function insertDataset(db: Db, data: Dataset): void {
  db.exec('BEGIN');
  try {
    insertRows(db, 'branches', data.branches);
    insertRows(db, 'customers', data.customers);
    insertRows(db, 'applications', data.applications);
    insertRows(db, 'transactions', data.transactions);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function seedIfEmpty(db: Db, seed: number = DEFAULT_SEED): boolean {
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM branches').get() as { n: number };
  if (n > 0) return false;
  insertDataset(db, generateDataset(seed));
  return true;
}
