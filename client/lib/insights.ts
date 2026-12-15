import type { AnsweredResponse, Cell, Column } from '@cda/shared';
import { dimensionLabel } from './format';

export interface Kpi {
  label: string;
  value: number | null;
  column: Column;
  caption?: string;
  emphasis?: boolean;
}

const num = (c: Cell | undefined) => (typeof c === 'number' ? c : null);

export function metricColumn(res: AnsweredResponse): Column {
  return res.columns.find((c) => c.role === 'metric')!;
}

/** Human label for a row from its dimension columns ("Mumbai Fort · Apr 2025"). */
export function rowLabel(res: AnsweredResponse, row: Record<string, Cell>): string {
  return res.intent.groupBy.map((d) => dimensionLabel(d, row[d])).join(' · ');
}

/**
 * KPI cards derived from returned rows. Aggregates are recomputed correctly per unit:
 * rates from summed numerators/denominators, averages weighted by transaction count.
 */
export function computeKpis(res: AnsweredResponse): Kpi[] {
  const metric = metricColumn(res);
  const supporting = res.columns.filter((c) => c.role === 'supporting');
  const rows = res.rows;
  if (rows.length === 0) return [];

  if (rows.length === 1) {
    const row = rows[0]!;
    const caption = res.intent.groupBy.length ? rowLabel(res, row) : undefined;
    return [
      { label: metric.label, value: num(row[metric.key]), column: metric, emphasis: true, ...(caption ? { caption } : {}) },
      ...supporting.map((c) => ({ label: c.label, value: num(row[c.key]), column: c })),
    ];
  }

  const valued = rows.filter((r) => num(r[metric.key]) !== null);
  const partial = res.intent.limit !== null || res.meta.truncated;
  const scope = partial ? `across ${rows.length} shown` : `across ${rows.length} groups`;
  const shownSuffix = partial ? ` (${rows.length} shown)` : '';
  const sum = (key: string) => rows.reduce((s, r) => s + (num(r[key]) ?? 0), 0);

  let overall: Kpi;
  const denominator = supporting.find((c) => c.key === 'decided_applications');
  const numerator = supporting.find((c) => c !== denominator && c.unit === 'count');
  if (metric.unit === 'percent' && denominator && numerator) {
    const d = sum(denominator.key);
    overall = { label: `Overall rate${shownSuffix}`, value: d ? Math.round((10000 * sum(numerator.key)) / d) / 100 : null, column: metric, caption: `${sum(numerator.key).toLocaleString('en-IN')} of ${d.toLocaleString('en-IN')} decided`, emphasis: true };
  } else if (metric.key === 'average_transaction_value' && supporting.some((c) => c.key === 'transaction_count')) {
    const count = sum('transaction_count');
    const weighted = rows.reduce((s, r) => s + (num(r[metric.key]) ?? 0) * (num(r.transaction_count) ?? 0), 0);
    overall = { label: `Weighted average${shownSuffix}`, value: count ? Math.round(weighted / count) : null, column: metric, caption: `${count.toLocaleString('en-IN')} transactions`, emphasis: true };
  } else {
    overall = { label: 'Total', value: sum(metric.key), column: metric, caption: scope, emphasis: true };
  }

  if (valued.length === 0) return [overall];
  const byValue = [...valued].sort((a, b) => num(b[metric.key])! - num(a[metric.key])!);
  const hi = byValue[0]!;
  const lo = byValue.at(-1)!;
  return [
    overall,
    { label: 'Highest', value: num(hi[metric.key]), column: metric, caption: rowLabel(res, hi) },
    { label: 'Lowest', value: num(lo[metric.key]), column: metric, caption: rowLabel(res, lo) },
    { label: 'Groups', value: rows.length, column: { key: 'groups', label: 'Groups', role: 'supporting', type: 'number', unit: 'count' }, caption: partial ? 'limited view' : 'in result' },
  ];
}

// ---------------------------------------------------------------- chart shaping

export const MAX_SERIES = 8;

export interface ChartData {
  data: Record<string, string | number | null>[];
  series: string[];
  /** Series dropped beyond MAX_SERIES (still visible in the table). */
  hiddenSeries: number;
}

/**
 * Shapes rows for Recharts. With a series dimension, rows are pivoted so each x value
 * has one key per series. Series are ordered by name so a colour follows its entity.
 */
export function shapeChartData(res: AnsweredResponse): ChartData | null {
  const chart = res.chart;
  if (!chart || chart.type === 'kpi' || !chart.xKey) return null;
  const xKey = chart.xKey;
  const label = (row: Record<string, Cell>) => dimensionLabel(xKey, row[xKey]);

  if (!chart.seriesKey) {
    return {
      data: res.rows.map((r, i) => ({ x: label(r), [chart.yKey]: num(r[chart.yKey]), __i: i })),
      series: [chart.yKey],
      hiddenSeries: 0,
    };
  }
  const seriesKey = chart.seriesKey;
  const allSeries = [...new Set(res.rows.map((r) => dimensionLabel(seriesKey, r[seriesKey])))].sort();
  const series = allSeries.slice(0, MAX_SERIES);
  const byX = new Map<string, Record<string, string | number | null>>();
  const xOrder = xKey === 'month' ? [...res.rows].sort((a, b) => String(a[xKey]).localeCompare(String(b[xKey]))) : res.rows;
  for (const r of xOrder) {
    const x = label(r);
    const s = dimensionLabel(seriesKey, r[seriesKey]);
    if (!series.includes(s)) continue;
    const entry = byX.get(x) ?? { x };
    entry[s] = num(r[chart.yKey]);
    byX.set(x, entry);
  }
  return { data: [...byX.values()], series, hiddenSeries: allSeries.length - series.length };
}
