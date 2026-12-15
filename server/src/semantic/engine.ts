import {
  IntentResultSchema, type Filter, type IntentResult, type QueryIntent, type Sort,
} from '@cda/shared';
import type { IntentProvider } from './providers/types.js';
import {
  DIMENSIONS, FILTERS, METRICS, filterValues, supportsDimension, supportsFilter, type SemanticContext,
} from './registry.js';
import { clipRange, formatRange } from './time.js';

/** Default row cap when grouping by a high-cardinality dimension (e.g. customer) without a limit. */
export const DEFAULT_HIGH_CARDINALITY_LIMIT = 10;

export class IntentProviderError extends Error {
  constructor(message: string, readonly details?: unknown) {
    super(message);
  }
}

export interface IntentEngine {
  readonly provider: string;
  readonly context: SemanticContext;
  parse(question: string): Promise<IntentResult>;
}

export function createIntentEngine(provider: IntentProvider, context: SemanticContext): IntentEngine {
  return {
    provider: provider.name,
    context,
    async parse(question) {
      let raw: unknown;
      try {
        raw = await provider.parse(question, context);
      } catch (err) {
        throw new IntentProviderError(`Intent provider "${provider.name}" failed`, String(err));
      }
      const parsed = IntentResultSchema.safeParse(raw);
      if (!parsed.success) {
        throw new IntentProviderError(`Intent provider "${provider.name}" returned an invalid intent`, parsed.error.issues);
      }
      const result = parsed.data;
      return result.kind === 'query' ? normalizeQuery(result.intent, result.assumptions, context) : result;
    },
  };
}

const unsupported = (reason: string, suggestions: string[] = []): IntentResult => ({ kind: 'unsupported', reason, suggestions });

/**
 * Semantic validation + normalization. Applies to every provider, so an LLM can't
 * produce a combination the registry doesn't define.
 */
export function normalizeQuery(input: QueryIntent, assumptions: readonly string[], ctx: SemanticContext): IntentResult {
  const metric = METRICS[input.metric];
  const notes = [...assumptions];

  // Dimensions must exist on the metric's entity.
  const groupBy = [...new Set(input.groupBy)];
  const badDim = groupBy.find((d) => !supportsDimension(metric.entity, d));
  if (badDim) {
    const usable = Object.values(DIMENSIONS).filter((d) => supportsDimension(metric.entity, d.id));
    return unsupported(
      `${metric.label} can't be broken down by ${DIMENSIONS[badDim].label.toLowerCase()}: that dimension doesn't exist for ${metric.entity}.`,
      usable.slice(0, 3).map((d) => `${metric.label} by ${d.label.toLowerCase()}`),
    );
  }

  // Filters: field must apply to the entity; values must canonicalize to known values.
  const filters: Filter[] = [];
  for (const f of input.filters) {
    const def = FILTERS[f.field];
    if (!supportsFilter(metric.entity, f.field)) {
      return unsupported(`${def.label} filters don't apply to ${metric.label.toLowerCase()} (${metric.entity}).`);
    }
    const allowed = filterValues(f.field, ctx);
    const values: string[] = [];
    for (const raw of f.values) {
      const key = raw.toLowerCase();
      const match = allowed.find((a) => a.value.toLowerCase() === key || a.synonyms.includes(key));
      if (!match) {
        return unsupported(`Unknown ${def.label.toLowerCase()} "${raw}".`, [`Known values: ${allowed.map((a) => a.label).join(', ')}`]);
      }
      values.push(match.value);
    }
    const existing = filters.find((x) => x.field === f.field && x.exclude === f.exclude);
    if (existing) existing.values = [...new Set([...existing.values, ...values])];
    else filters.push({ field: f.field, values: [...new Set(values)], exclude: f.exclude });
  }
  if (metric.entity === 'transactions' && !filters.some((f) => f.field === 'transaction_status')) {
    filters.push({ field: 'transaction_status', values: ['success'], exclude: false });
    notes.push('Only successful transactions are included.');
  }

  // Time: clip to available data; reject if nothing overlaps.
  let timeRange = input.timeRange;
  if (timeRange) {
    const clipped = clipRange(timeRange, ctx.dataRange);
    if (!clipped) {
      return unsupported(`There is no data for ${formatRange(timeRange)}. Data covers ${formatRange(ctx.dataRange)}.`, [
        `${metric.label} for ${formatRange(ctx.dataRange)}`,
      ]);
    }
    if (clipped.from !== timeRange.from || clipped.to !== timeRange.to) {
      notes.push(`Time range limited to available data (${formatRange(clipped)}).`);
    }
    timeRange = clipped;
  }

  // Sort/limit only make sense with grouping; fill sensible defaults.
  let sort: Sort | null = null;
  let limit: number | null = null;
  if (groupBy.length > 0) {
    sort = input.sort;
    limit = input.limit;
    if (sort && sort.by !== 'metric' && !groupBy.includes(sort.by)) {
      notes.push(`Can't sort by ${sort.by} without grouping by it; sorting by ${metric.label.toLowerCase()} instead.`);
      sort = { by: 'metric', direction: sort.direction };
    }
    sort ??= groupBy.includes('month') && limit === null ? { by: 'month', direction: 'asc' } : { by: 'metric', direction: 'desc' };
    if (limit === null && groupBy.some((d) => DIMENSIONS[d].cardinality === 'high')) {
      limit = DEFAULT_HIGH_CARDINALITY_LIMIT;
      notes.push(`Showing the top ${limit} rows.`);
    }
  }

  return {
    kind: 'query',
    intent: { metric: metric.id, groupBy, filters, timeRange, sort, limit },
    assumptions: [...new Set(notes)],
  };
}
