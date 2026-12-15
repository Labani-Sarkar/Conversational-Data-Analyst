import { z } from 'zod';

/**
 * Structured intent contract. Providers (mock or LLM) emit this shape; the server
 * validates it and compiles it against the semantic registry. It deliberately has
 * no free-form fields that could carry SQL: everything is an enum or a validated value.
 */

export const METRIC_IDS = [
  'application_count',
  'approved_count',
  'rejected_count',
  'approval_rate',
  'rejection_rate',
  'transaction_count',
  'transaction_value',
  'average_transaction_value',
] as const;
export const DIMENSION_IDS = ['branch', 'region', 'customer', 'segment', 'month', 'product', 'category'] as const;
export const FILTER_FIELDS = [
  'segment',
  'branch',
  'region',
  'product',
  'category',
  'direction',
  'transaction_status',
  'application_status',
] as const;

export const MetricIdSchema = z.enum(METRIC_IDS);
export const DimensionIdSchema = z.enum(DIMENSION_IDS);
export const FilterFieldSchema = z.enum(FILTER_FIELDS);
export type MetricId = z.infer<typeof MetricIdSchema>;
export type DimensionId = z.infer<typeof DimensionIdSchema>;
export type FilterField = z.infer<typeof FilterFieldSchema>;

/** Calendar month, `YYYY-MM`. */
export const YearMonthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Expected YYYY-MM');

export const TimeRangeSchema = z
  .object({ from: YearMonthSchema, to: YearMonthSchema })
  .strict()
  .refine((r) => r.from <= r.to, 'timeRange.from must not be after timeRange.to');
export type TimeRange = z.infer<typeof TimeRangeSchema>;

export const FilterSchema = z
  .object({
    field: FilterFieldSchema,
    values: z.array(z.string().trim().min(1).max(64)).min(1).max(20),
    exclude: z.boolean().default(false),
  })
  .strict();
export type Filter = z.infer<typeof FilterSchema>;

export const SortSchema = z
  .object({
    by: z.union([z.literal('metric'), DimensionIdSchema]),
    direction: z.enum(['asc', 'desc']),
  })
  .strict();
export type Sort = z.infer<typeof SortSchema>;

export const QueryIntentSchema = z
  .object({
    metric: MetricIdSchema,
    groupBy: z.array(DimensionIdSchema).max(2).default([]),
    filters: z.array(FilterSchema).max(10).default([]),
    timeRange: TimeRangeSchema.nullable().default(null),
    sort: SortSchema.nullable().default(null),
    limit: z.number().int().min(1).max(100).nullable().default(null),
  })
  .strict();
export type QueryIntent = z.infer<typeof QueryIntentSchema>;

const Text = z.string().trim().min(1).max(500);

export const IntentResultSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('query'),
      intent: QueryIntentSchema,
      /** Interpretation choices made on the user's behalf, shown for transparency. */
      assumptions: z.array(Text).max(10).default([]),
    })
    .strict(),
  z
    .object({
      kind: z.literal('clarification'),
      question: Text,
      options: z.array(Text).min(2).max(8),
    })
    .strict(),
  z
    .object({
      kind: z.literal('unsupported'),
      reason: Text,
      suggestions: z.array(Text).max(5).default([]),
    })
    .strict(),
]);
export type IntentResult = z.infer<typeof IntentResultSchema>;

export const IntentResponseSchema = z.object({
  provider: z.string(),
  result: IntentResultSchema,
  /** Human-readable restatement of a query intent; null for clarifications/unsupported. */
  interpretation: z.string().nullable(),
});
export type IntentResponse = z.infer<typeof IntentResponseSchema>;
