import type { DimensionId, FilterField, MetricId, MetricUnit } from '@cda/shared';
import type { Entity } from '../semantic/registry.js';

/**
 * Allowlisted SQL fragments, keyed by semantic-registry ids. These constants are the
 * ONLY SQL text that can reach the database; user-derived values are always bound as
 * parameters. `Record<…Id, …>` makes the compiler fail to typecheck if the registry
 * gains an id without a mapping here.
 */

export interface EntitySql {
  from: string;
  /** Date/datetime column used for time filters and the month dimension. */
  timeColumn: string;
}

export const ENTITY_SQL: Record<Entity, EntitySql> = {
  applications: {
    from: 'applications a\n  JOIN customers c ON c.id = a.customer_id\n  JOIN branches b ON b.id = a.branch_id',
    timeColumn: 'a.applied_on',
  },
  transactions: {
    // Transactions roll up to the customer's home branch.
    from: 'transactions t\n  JOIN customers c ON c.id = t.customer_id\n  JOIN branches b ON b.id = c.home_branch_id',
    timeColumn: 't.txn_at',
  },
};

export interface SqlColumn {
  key: string;
  label: string;
  expr: string;
  unit: MetricUnit;
}

export interface MetricSql {
  /** Aggregate expression; must be NULL (not an error) when its denominator is zero. */
  value: string;
  /** Supporting columns that make the metric auditable (numerator/denominator, counts). */
  supporting: readonly SqlColumn[];
  /** Conditions that are part of the metric's definition. */
  where: readonly string[];
}

const APPROVED = "a.status IN ('approved', 'disbursed')";
const REJECTED = "a.status = 'rejected'";
const DECIDED = "a.status IN ('approved', 'disbursed', 'rejected')";
export const SUCCESSFUL_CONDITION = "t.status = 'success'";
const SUCCESSFUL = SUCCESSFUL_CONDITION;

const count = (key: string, label: string, condition: string): SqlColumn => ({
  key, label, expr: `COALESCE(SUM(${condition}), 0)`, unit: 'count',
});
const DECIDED_COL = count('decided_applications', 'Decided applications', DECIDED);
const TXN_COUNT: SqlColumn = { key: 'transaction_count', label: 'Transactions', expr: 'COUNT(*)', unit: 'count' };

export const METRIC_SQL: Record<MetricId, MetricSql> = {
  application_count: { value: 'COUNT(*)', supporting: [], where: [] },
  approved_count: { value: `COALESCE(SUM(${APPROVED}), 0)`, supporting: [], where: [] },
  rejected_count: { value: `COALESCE(SUM(${REJECTED}), 0)`, supporting: [], where: [] },
  // Rates are over decided applications only; NULLIF turns a zero denominator into NULL.
  approval_rate: {
    value: `ROUND(100.0 * SUM(${APPROVED}) / NULLIF(SUM(${DECIDED}), 0), 2)`,
    supporting: [count('approved_applications', 'Approved applications', APPROVED), DECIDED_COL],
    where: [],
  },
  rejection_rate: {
    value: `ROUND(100.0 * SUM(${REJECTED}) / NULLIF(SUM(${DECIDED}), 0), 2)`,
    supporting: [count('rejected_applications', 'Rejected applications', REJECTED), DECIDED_COL],
    where: [],
  },
  transaction_count: { value: 'COUNT(*)', supporting: [], where: [] },
  transaction_value: { value: 'COALESCE(SUM(t.amount_paise), 0)', supporting: [TXN_COUNT], where: [SUCCESSFUL] },
  average_transaction_value: { value: 'CAST(ROUND(AVG(t.amount_paise)) AS INTEGER)', supporting: [TXN_COUNT], where: [SUCCESSFUL] },
};

export interface DimensionSql {
  /** Output columns; the first is the display key. `{time}` is replaced by the entity's time column. */
  columns: readonly { key: string; label: string; expr: string }[];
  groupBy: string;
  orderBy: string;
}

export const DIMENSION_SQL: Record<DimensionId, DimensionSql> = {
  branch: {
    columns: [{ key: 'branch', label: 'Branch', expr: 'b.name' }, { key: 'branch_code', label: 'Branch code', expr: 'b.branch_code' }],
    groupBy: 'b.id', orderBy: 'b.name',
  },
  region: { columns: [{ key: 'region', label: 'Region', expr: 'b.region' }], groupBy: 'b.region', orderBy: 'b.region' },
  customer: {
    columns: [{ key: 'customer', label: 'Customer', expr: 'c.full_name' }, { key: 'customer_code', label: 'Customer code', expr: 'c.customer_code' }],
    groupBy: 'c.id', orderBy: 'c.customer_code',
  },
  segment: { columns: [{ key: 'segment', label: 'Segment', expr: 'c.segment' }], groupBy: 'c.segment', orderBy: 'c.segment' },
  month: { columns: [{ key: 'month', label: 'Month', expr: 'substr({time}, 1, 7)' }], groupBy: 'substr({time}, 1, 7)', orderBy: 'substr({time}, 1, 7)' },
  product: { columns: [{ key: 'product', label: 'Product', expr: 'a.product' }], groupBy: 'a.product', orderBy: 'a.product' },
  category: { columns: [{ key: 'category', label: 'Category', expr: 't.category' }], groupBy: 't.category', orderBy: 't.category' },
};

export const FILTER_SQL: Record<FilterField, string> = {
  segment: 'c.segment',
  branch: 'b.branch_code',
  region: 'b.region',
  product: 'a.product',
  category: 't.category',
  direction: 't.direction',
  transaction_status: 't.status',
  application_status: 'a.status',
};
