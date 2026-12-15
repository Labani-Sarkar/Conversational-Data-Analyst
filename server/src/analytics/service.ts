import type { AnalyticsResponse } from '@cda/shared';
import type { Db } from '../db/client.js';
import { describeIntent, type IntentEngine } from '../semantic/index.js';
import { DIMENSIONS, METRICS } from '../semantic/registry.js';
import { compileIntent, renderSqlPreview } from './compiler.js';
import { executeQuery } from './executor.js';
import { buildAnswer, recommendChart } from './presenter.js';

export const DEFAULT_MAX_ROWS = 500;

export interface AnalyticsService {
  query(question: string): Promise<AnalyticsResponse>;
}

export interface AnalyticsDeps {
  engine: IntentEngine;
  /** Read-only connection (see db/readonly.ts). */
  db: Db;
  maxRows?: number;
}

const round = (ms: number) => Math.round(ms * 100) / 100;

/** question → intent (engine) → allowlisted, parameterized SQL → bounded rows → typed answer. */
export function createAnalyticsService({ engine, db, maxRows = DEFAULT_MAX_ROWS }: AnalyticsDeps): AnalyticsService {
  return {
    async query(question) {
      const started = performance.now();
      const executedAt = new Date().toISOString();
      const { result, provider } = await engine.parseWithSource(question);
      const parseMs = round(performance.now() - started);
      const meta = (queryMs: number | null) => ({
        provider,
        executedAt,
        durationMs: { parse: parseMs, query: queryMs, total: round(performance.now() - started) },
      });

      if (result.kind === 'clarification') {
        return { status: 'clarification', question, message: result.question, options: result.options, meta: meta(null) };
      }
      if (result.kind === 'unsupported') {
        return { status: 'unsupported', question, message: result.reason, suggestions: result.suggestions, meta: meta(null) };
      }

      const { intent } = result;
      const metric = METRICS[intent.metric];
      const compiled = compileIntent(intent, maxRows);
      const executed = executeQuery(db, compiled);
      const answer = buildAnswer(intent, executed.rows, engine.context);

      return {
        status: 'answered',
        question,
        answer: executed.truncated ? `${answer} Showing the first ${maxRows} rows.` : answer,
        interpretation: describeIntent(intent, engine.context),
        intent,
        assumptions: result.assumptions,
        metric: { id: metric.id, label: metric.label, unit: metric.unit, definition: metric.description },
        dimensions: intent.groupBy.map((d) => ({ id: d, label: DIMENSIONS[d].label, definition: DIMENSIONS[d].description })),
        columns: compiled.columns,
        rows: executed.rows,
        chart: recommendChart(intent, executed.rows),
        sql: { preview: renderSqlPreview(compiled.sql, compiled.params), parameterCount: compiled.params.length },
        meta: {
          ...meta(executed.durationMs),
          rowCount: executed.rows.length,
          truncated: executed.truncated,
          maxRows,
          dataRange: engine.context.dataRange,
        },
      };
    },
  };
}
