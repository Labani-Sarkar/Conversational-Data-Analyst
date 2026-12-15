import { describe, expect, it } from 'vitest';
import type { AnsweredResponse, Column, QueryIntent } from '@cda/shared';
import { computeKpis, shapeChartData } from './insights';

const dim = (key: string): Column => ({ key, label: key, role: 'dimension', type: 'string', unit: null });
const num = (key: string, unit: Column['unit'], role: Column['role'] = 'supporting'): Column => ({ key, label: key, role, type: 'number', unit });

function answered(over: { intent: Partial<QueryIntent>; columns: Column[]; rows: AnsweredResponse['rows']; chart?: AnsweredResponse['chart'] }): AnsweredResponse {
  const metric = over.columns.find((c) => c.role === 'metric')!;
  return {
    status: 'answered', question: 'q', answer: 'a', interpretation: 'i', assumptions: [],
    intent: { metric: metric.key as QueryIntent['metric'], groupBy: [], filters: [], timeRange: null, sort: null, limit: null, ...over.intent },
    metric: { id: metric.key as QueryIntent['metric'], label: 'M', unit: metric.unit!, definition: 'd' },
    dimensions: [], columns: over.columns, rows: over.rows, chart: over.chart ?? null,
    sql: { preview: 'SELECT 1', parameterCount: 0 },
    meta: { provider: 'mock', executedAt: '2026-01-01T00:00:00.000Z', durationMs: { parse: 1, query: 1, total: 2 }, rowCount: over.rows.length, truncated: false, maxRows: 500, dataRange: { from: '2025-04', to: '2026-03' } },
  };
}

describe('computeKpis', () => {
  it('computes an overall rate from summed numerators/denominators, not an average of rates', () => {
    const res = answered({
      intent: { groupBy: ['segment'] },
      columns: [dim('segment'), num('approval_rate', 'percent', 'metric'), num('approved_applications', 'count'), num('decided_applications', 'count')],
      rows: [
        { segment: 'A', approval_rate: 90, approved_applications: 9, decided_applications: 10 },
        { segment: 'B', approval_rate: 10, approved_applications: 10, decided_applications: 100 },
      ],
    });
    const [overall, hi, lo, groups] = computeKpis(res);
    expect(overall).toMatchObject({ label: 'Overall rate', value: 17.27 }); // 19/110, not (90+10)/2
    expect(hi).toMatchObject({ value: 90, caption: 'A' });
    expect(lo).toMatchObject({ value: 10, caption: 'B' });
    expect(groups?.value).toBe(2);
  });

  it('weights average transaction value by transaction count', () => {
    const res = answered({
      intent: { groupBy: ['segment'] },
      columns: [dim('segment'), num('average_transaction_value', 'paise', 'metric'), num('transaction_count', 'count')],
      rows: [
        { segment: 'A', average_transaction_value: 1000, transaction_count: 1 },
        { segment: 'B', average_transaction_value: 100, transaction_count: 9 },
      ],
    });
    expect(computeKpis(res)[0]).toMatchObject({ label: 'Weighted average', value: 190, caption: '10 transactions' });
    expect(computeKpis({ ...res, intent: { ...res.intent, limit: 2 } })[0]?.label).toBe('Weighted average (2 shown)');
  });

  it('shows a single result as a hero with its supporting numbers', () => {
    const res = answered({
      intent: { groupBy: ['branch'], limit: 1 },
      columns: [dim('branch'), num('application_count', 'count', 'metric')],
      rows: [{ branch: 'Mumbai Fort', application_count: 35 }],
    });
    expect(computeKpis(res)).toEqual([expect.objectContaining({ value: 35, caption: 'Mumbai Fort', emphasis: true })]);
  });
});

describe('shapeChartData', () => {
  it('pivots a series dimension with stable, name-ordered series', () => {
    const res = answered({
      intent: { groupBy: ['region', 'month'] },
      columns: [dim('region'), dim('month'), num('transaction_count', 'count', 'metric')],
      rows: [
        { region: 'West', month: '2025-05', transaction_count: 3 },
        { region: 'East', month: '2025-04', transaction_count: 1 },
        { region: 'West', month: '2025-04', transaction_count: 2 },
      ],
      chart: { type: 'line', title: 't', xKey: 'month', yKey: 'transaction_count', seriesKey: 'region', unit: 'count' },
    });
    expect(shapeChartData(res)).toEqual({
      series: ['East', 'West'],
      hiddenSeries: 0,
      data: [{ x: 'Apr 2025', East: 1, West: 2 }, { x: 'May 2025', West: 3 }],
    });
  });

  it('returns null for KPI results', () => {
    const res = answered({ intent: {}, columns: [num('transaction_count', 'count', 'metric')], rows: [{ transaction_count: 5 }], chart: { type: 'kpi', title: 't', xKey: null, yKey: 'transaction_count', seriesKey: null, unit: 'count' } });
    expect(shapeChartData(res)).toBeNull();
  });
});
