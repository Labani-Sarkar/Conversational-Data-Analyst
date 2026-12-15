import type { Column, QueryIntent } from '@cda/shared';
import { METRICS } from '../semantic/registry.js';
import { addMonths } from '../semantic/time.js';
import { DIMENSION_SQL, ENTITY_SQL, FILTER_SQL, METRIC_SQL, SUCCESSFUL_CONDITION } from './sql-catalog.js';

export type SqlParam = string | number;

export interface CompiledQuery {
  sql: string;
  params: SqlParam[];
  columns: Column[];
  /** Rows to return; the SQL fetches one extra row to detect truncation. */
  limit: number;
  /** True when the server row cap (not a user-requested top-N) sets the limit. */
  cappedByMaxRows: boolean;
}

/**
 * Compiles a validated intent into parameterized SQL using only allowlisted fragments.
 * Identifiers and expressions come from the catalog; every value is a `?` parameter.
 */
export function compileIntent(intent: QueryIntent, maxRows: number): CompiledQuery {
  const metric = METRICS[intent.metric];
  const entity = ENTITY_SQL[metric.entity];
  const metricSql = METRIC_SQL[intent.metric];
  const withTime = (expr: string) => expr.replaceAll('{time}', entity.timeColumn);

  const select: string[] = [];
  const columns: Column[] = [];
  for (const dim of intent.groupBy) {
    for (const col of DIMENSION_SQL[dim].columns) {
      select.push(`${withTime(col.expr)} AS ${col.key}`);
      columns.push({ key: col.key, label: col.label, role: 'dimension', type: 'string', unit: null });
    }
  }
  select.push(`${metricSql.value} AS ${metric.id}`);
  columns.push({ key: metric.id, label: metric.label, role: 'metric', type: 'number', unit: metric.unit });
  for (const col of metricSql.supporting) {
    select.push(`${col.expr} AS ${col.key}`);
    columns.push({ key: col.key, label: col.label, role: 'supporting', type: 'number', unit: col.unit });
  }

  const where = [...metricSql.where];
  const params: SqlParam[] = [];
  const builtInSuccess = metricSql.where.includes(SUCCESSFUL_CONDITION);
  for (const f of intent.filters) {
    // Skip a "successful only" filter the metric definition already enforces.
    const isSuccessOnly = f.field === 'transaction_status' && !f.exclude && f.values.length === 1 && f.values[0] === 'success';
    if (builtInSuccess && isSuccessOnly) continue;
    where.push(`${FILTER_SQL[f.field]} ${f.exclude ? 'NOT IN' : 'IN'} (${f.values.map(() => '?').join(', ')})`);
    params.push(...f.values);
  }
  if (intent.timeRange) {
    // Half-open month range keeps the time-column index usable for both dates and datetimes.
    where.push(`${entity.timeColumn} >= ?`, `${entity.timeColumn} < ?`);
    params.push(`${intent.timeRange.from}-01`, `${addMonths(intent.timeRange.to, 1)}-01`);
  }

  const groupBy = intent.groupBy.map((d) => withTime(DIMENSION_SQL[d].groupBy));
  const dimOrder = intent.groupBy.map((d) => `${withTime(DIMENSION_SQL[d].orderBy)} ASC`);
  let orderBy = dimOrder;
  if (intent.sort?.by === 'metric') {
    orderBy = [`${metric.id} ${intent.sort.direction.toUpperCase()} NULLS LAST`, ...dimOrder];
  } else if (intent.sort) {
    const by = intent.sort.by;
    orderBy = [`${withTime(DIMENSION_SQL[by].orderBy)} ${intent.sort.direction.toUpperCase()}`, ...dimOrder.filter((_, i) => intent.groupBy[i] !== by)];
  }

  const limit = Math.min(intent.limit ?? maxRows, maxRows);
  const sql = [
    `SELECT ${select.join(',\n       ')}`,
    `FROM ${entity.from}`,
    where.length ? `WHERE ${where.join('\n  AND ')}` : null,
    groupBy.length ? `GROUP BY ${groupBy.join(', ')}` : null,
    orderBy.length ? `ORDER BY ${orderBy.join(', ')}` : null,
    'LIMIT ?',
  ]
    .filter((line): line is string => line !== null)
    .join('\n');
  params.push(limit + 1);

  return { sql, params, columns, limit, cappedByMaxRows: intent.limit === null || intent.limit > maxRows };
}

/** Display-only SQL with parameters inlined as escaped literals. Never executed. */
export function renderSqlPreview(sql: string, params: readonly SqlParam[]): string {
  let i = 0;
  return sql.replace(/\?/g, () => {
    const value = params[i++];
    return typeof value === 'number' ? String(value) : `'${String(value).replaceAll("'", "''")}'`;
  });
}
