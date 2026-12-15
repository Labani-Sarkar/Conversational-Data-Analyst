import { constants, DatabaseSync } from 'node:sqlite';
import type { Db } from './client.js';

/** Authorizer actions an aggregate SELECT needs. Everything else (writes, DDL, ATTACH, PRAGMA…) is denied. */
const ALLOWED_ACTIONS = new Set([constants.SQLITE_SELECT, constants.SQLITE_READ, constants.SQLITE_FUNCTION]);

/**
 * Opens a separate connection for analytics with three independent write barriers:
 * 1. the file is opened read-only, 2. `query_only` is on, 3. an authorizer allows only reads.
 */
export function openReadOnlyDb(path: string): Db {
  if (path === ':memory:') {
    throw new Error('Read-only analytics access needs a file-backed DATABASE_PATH (":memory:" cannot be shared across connections)');
  }
  const db = new DatabaseSync(path, { readOnly: true });
  db.exec('PRAGMA query_only = ON');
  db.setAuthorizer((action) => (ALLOWED_ACTIONS.has(action) ? constants.SQLITE_OK : constants.SQLITE_DENY));
  return db;
}
