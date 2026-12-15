import type { Cell } from '@cda/shared';
import type { Db } from '../db/client.js';
import type { CompiledQuery } from './compiler.js';

export class AnalyticsQueryError extends Error {}

export interface QueryResult {
  rows: Record<string, Cell>[];
  truncated: boolean;
  durationMs: number;
}

const SINGLE_SELECT = /^SELECT\s[^;]*$/;

/** Executes compiled SQL on the read-only connection, bounding the result set. */
export function executeQuery(db: Db, query: CompiledQuery): QueryResult {
  // Defence in depth: compiled SQL is always a single SELECT with no statement separators or comments.
  if (!SINGLE_SELECT.test(query.sql) || query.sql.includes('--') || query.sql.includes('/*')) {
    throw new AnalyticsQueryError('Refusing to execute non-SELECT SQL');
  }
  const started = performance.now();
  let raw: unknown[];
  try {
    raw = db.prepare(query.sql).all(...query.params);
  } catch (err) {
    throw new AnalyticsQueryError(err instanceof Error ? err.message : String(err));
  }
  const durationMs = Math.round((performance.now() - started) * 100) / 100;

  const rows = (raw as Record<string, unknown>[]).slice(0, query.limit).map((row) => {
    const out: Record<string, Cell> = {};
    for (const col of query.columns) {
      const value = row[col.key];
      out[col.key] = typeof value === 'bigint' ? Number(value) : (value as Cell) ?? null;
    }
    return out;
  });
  return { rows, truncated: query.cappedByMaxRows && raw.length > query.limit, durationMs };
}
