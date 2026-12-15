import {
  formatMetricValue, type Cell, type ChartRecommendation, type DimensionId, type FilterField, type QueryIntent,
} from '@cda/shared';
import { describeScope } from '../semantic/describe.js';
import { DIMENSIONS, METRICS, filterValues, type MetricDef, type SemanticContext } from '../semantic/registry.js';
import { formatMonth } from '../semantic/time.js';
import { DIMENSION_SQL } from './sql-catalog.js';

type Row = Record<string, Cell>;

const displayKey = (dim: DimensionId) => DIMENSION_SQL[dim].columns[0]!.key;
const num = (cell: Cell | undefined): number | null => (typeof cell === 'number' ? cell : null);
const CODED_DIMENSIONS: ReadonlySet<DimensionId> = new Set(['product', 'category']);

function valueLabel(dim: DimensionId, value: Cell | undefined, ctx: SemanticContext): string {
  if (typeof value !== 'string') return String(value ?? 'n/a');
  if (dim === 'month') return formatMonth(value);
  if (CODED_DIMENSIONS.has(dim)) return filterValues(dim as FilterField, ctx).find((v) => v.value === value)?.label ?? value;
  return value;
}

/** What a NULL metric means, for the answer text. */
function emptyBasis(metric: MetricDef): string {
  return metric.unit === 'percent' ? 'no decided applications' : 'no successful transactions';
}

function rateDetail(metric: MetricDef, row: Row): string {
  const numerator = metric.id === 'approval_rate' ? row.approved_applications : metric.id === 'rejection_rate' ? row.rejected_applications : undefined;
  if (numerator === undefined) return '';
  return ` (${formatMetricValue(num(numerator), 'count')} of ${formatMetricValue(num(row.decided_applications), 'count')} decided applications)`;
}

/** Deterministic, data-grounded one-paragraph answer. */
export function buildAnswer(intent: QueryIntent, rows: readonly Row[], ctx: SemanticContext): string {
  const metric = METRICS[intent.metric];
  const name = metric.label.toLowerCase();
  const scope = describeScope(intent, ctx);
  const fmt = (r: Row) => formatMetricValue(num(r[metric.id]), metric.unit);
  const label = (r: Row) => intent.groupBy.map((d) => valueLabel(d, r[displayKey(d)], ctx)).join(' · ');

  if (rows.length === 0) return `No data matched ${name}${scope}.`;

  if (intent.groupBy.length === 0) {
    const row = rows[0]!;
    if (num(row[metric.id]) === null) return `${metric.label}${scope} can't be calculated: there are ${emptyBasis(metric)} in scope.`;
    return `${metric.label}${scope} was ${fmt(row)}${rateDetail(metric, row)}.`;
  }

  const valued = rows.filter((r) => num(r[metric.id]) !== null);
  const missing = rows.length - valued.length;
  const missingNote = missing ? ` ${missing} ${missing === 1 ? 'group has' : 'groups have'} ${emptyBasis(metric)}, so no value.` : '';
  if (valued.length === 0) return `${metric.label} can't be calculated${scope}: every group has ${emptyBasis(metric)}.`;

  if (intent.limit === 1 && intent.sort?.by === 'metric') {
    const top = valued[0]!;
    return `${label(top)} had the ${intent.sort.direction === 'desc' ? 'highest' : 'lowest'} ${name}${scope}: ${fmt(top)}${rateDetail(metric, top)}.`;
  }
  if (intent.groupBy.length === 1 && intent.groupBy[0] === 'month' && intent.sort?.by === 'month' && valued.length > 1) {
    const first = valued[0]!;
    const last = valued.at(-1)!;
    const peak = valued.reduce((a, b) => (num(b[metric.id])! > num(a[metric.id])! ? b : a));
    return `${metric.label}${scope} went from ${fmt(first)} in ${label(first)} to ${fmt(last)} in ${label(last)}, peaking at ${fmt(peak)} in ${label(peak)}.${missingNote}`;
  }
  if (intent.limit !== null && intent.sort?.by === 'metric') {
    const shown = valued.slice(0, 5).map((r) => `${label(r)} (${fmt(r)})`).join(', ');
    return `${intent.sort.direction === 'desc' ? 'Top' : 'Bottom'} ${valued.length} by ${name}${scope}: ${shown}${valued.length > 5 ? ', …' : ''}.`;
  }
  if (valued.length === 1) return `${metric.label}${scope}: ${label(valued[0]!)} at ${fmt(valued[0]!)}.${missingNote}`;

  const byValue = [...valued].sort((a, b) => num(b[metric.id])! - num(a[metric.id])!);
  const hi = byValue[0]!;
  const lo = byValue.at(-1)!;
  const dims = intent.groupBy.map((d) => DIMENSIONS[d].label.toLowerCase()).join(' and ');
  return `${metric.label} by ${dims}${scope}: highest is ${label(hi)} at ${fmt(hi)}, lowest is ${label(lo)} at ${fmt(lo)} (${valued.length} groups).${missingNote}`;
}

/** Chart suggestion from the result shape: KPI for a single number, line over time, bars otherwise. */
export function recommendChart(intent: QueryIntent, rows: readonly Row[]): ChartRecommendation | null {
  if (rows.length === 0) return null;
  const metric = METRICS[intent.metric];
  const dims = intent.groupBy.map((d) => DIMENSIONS[d].label.toLowerCase()).join(' and ');
  const title = dims ? `${metric.label} by ${dims}` : metric.label;
  const base = { title, yKey: metric.id, unit: metric.unit };

  if (intent.groupBy.length === 0) return { ...base, type: 'kpi', xKey: null, seriesKey: null };
  if (intent.groupBy.includes('month') && rows.length > 1) {
    const other = intent.groupBy.find((d) => d !== 'month');
    return { ...base, type: 'line', xKey: 'month', seriesKey: other ? displayKey(other) : null };
  }
  const [first, second] = intent.groupBy as [DimensionId, DimensionId | undefined];
  return { ...base, type: 'bar', xKey: displayKey(first), seriesKey: second ? displayKey(second) : null };
}
