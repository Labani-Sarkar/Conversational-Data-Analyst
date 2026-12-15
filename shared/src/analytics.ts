import { z } from 'zod';
import { METRIC_UNITS } from './format.js';
import { DimensionIdSchema, MetricIdSchema, QueryIntentSchema, TimeRangeSchema } from './intent.js';

export const AnalyticsRequestSchema = z.object({
  question: z.string().trim().min(1, 'Question is required').max(1000),
});
export type AnalyticsRequest = z.infer<typeof AnalyticsRequestSchema>;

export const MetricUnitSchema = z.enum(METRIC_UNITS);

export const CellSchema = z.union([z.string(), z.number(), z.null()]);
export type Cell = z.infer<typeof CellSchema>;

export const ColumnSchema = z.object({
  key: z.string(),
  label: z.string(),
  role: z.enum(['dimension', 'metric', 'supporting']),
  type: z.enum(['string', 'number']),
  unit: MetricUnitSchema.nullable(),
});
export type Column = z.infer<typeof ColumnSchema>;

export const ChartRecommendationSchema = z.object({
  type: z.enum(['kpi', 'bar', 'line']),
  title: z.string(),
  /** Category / time axis column; null for KPIs. */
  xKey: z.string().nullable(),
  yKey: z.string(),
  /** Column that splits rows into series (second dimension), if any. */
  seriesKey: z.string().nullable(),
  unit: MetricUnitSchema,
});
export type ChartRecommendation = z.infer<typeof ChartRecommendationSchema>;

const DurationsSchema = z.object({
  parse: z.number().nonnegative(),
  query: z.number().nonnegative().nullable(),
  total: z.number().nonnegative(),
});

const MetaSchema = z.object({
  provider: z.string(),
  executedAt: z.iso.datetime(),
  durationMs: DurationsSchema,
});

export const AnalyticsResponseSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('answered'),
    question: z.string(),
    answer: z.string(),
    interpretation: z.string(),
    intent: QueryIntentSchema,
    assumptions: z.array(z.string()),
    metric: z.object({ id: MetricIdSchema, label: z.string(), unit: MetricUnitSchema, definition: z.string() }),
    dimensions: z.array(z.object({ id: DimensionIdSchema, label: z.string(), definition: z.string() })),
    columns: z.array(ColumnSchema),
    rows: z.array(z.record(z.string(), CellSchema)),
    chart: ChartRecommendationSchema.nullable(),
    sql: z.object({
      /** Display-only rendering with literals inlined; execution always uses bound parameters. */
      preview: z.string(),
      parameterCount: z.number().int().nonnegative(),
    }),
    meta: MetaSchema.extend({
      rowCount: z.number().int().nonnegative(),
      truncated: z.boolean(),
      maxRows: z.number().int().positive(),
      dataRange: TimeRangeSchema,
    }),
  }),
  z.object({
    status: z.literal('clarification'),
    question: z.string(),
    message: z.string(),
    options: z.array(z.string()),
    meta: MetaSchema,
  }),
  z.object({
    status: z.literal('unsupported'),
    question: z.string(),
    message: z.string(),
    suggestions: z.array(z.string()),
    meta: MetaSchema,
  }),
]);
export type AnalyticsResponse = z.infer<typeof AnalyticsResponseSchema>;
export type AnsweredResponse = Extract<AnalyticsResponse, { status: 'answered' }>;
