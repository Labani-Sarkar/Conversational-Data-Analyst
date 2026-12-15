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
  /** Configured provider, e.g. "anthropic" or "mock". */
  readonly provider: string;
  readonly context: SemanticContext;
  parse(question: string): Promise<IntentResult>;
  /** Like parse, also reporting which provider produced the result (differs after a fallback). */
  parseWithSource(question: string): Promise<{ result: IntentResult; provider: string }>;
}

export interface IntentEngineOptions {
  /** Used when the primary provider fails, times out or returns an invalid intent. */
  fallback?: IntentProvider;
  onFallback?(info: { from: string; to: string; error: IntentProviderError }): void;
}

export function createIntentEngine(provider: IntentProvider, context: SemanticContext, options: IntentEngineOptions = {}): IntentEngine {
  const { fallback, onFallback } = options;

  async function run(p: IntentProvider, question: string): Promise<IntentResult> {
    let raw: unknown;
    try {
      raw = await p.parse(question, context);
    } catch (err) {
      throw new IntentProviderError(`Intent provider "${p.name}" failed`, String(err));
    }
    const parsed = IntentResultSchema.safeParse(raw);
    if (!parsed.success) {
      throw new IntentProviderError(`Intent provider "${p.name}" returned an invalid intent`, parsed.error.issues);
    }
    const result = parsed.data;
    return result.kind === 'query' ? normalizeQuery(result.intent, result.assumptions, context) : result;
  }

  async function parseWithSource(question: string) {
    try {
      return { result: await run(provider, question), provider: provider.name };
    } catch (err) {
      if (!fallback || !(err instanceof IntentProviderError)) throw err;
      onFallback?.({ from: provider.name, to: fallback.name, error: err });
      return { result: await run(fallback, question), provider: `${fallback.name} (fallback from ${provider.name})` };
    }
  }

  return {
    provider: provider.name,
    context,
    parseWithSource,
    parse: async (question) => (await parseWithSource(question)).result,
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
  if (metric.entity === 'transactions') {
    const status = filters.find((f) => f.field === 'transaction_status');
    const successOnly = status && !status.exclude && status.values.length === 1 && status.values[0] === 'success';
    if (metric.successfulOnly && status && !successOnly) {
      return unsupported(
        `${metric.label} is only defined over successful transactions; failed, pending and reversed transactions have no settled value.`,
        ['Failed transaction count by category', `${metric.label} by month`],
      );
    }
    if (!status) {
      filters.push({ field: 'transaction_status', values: ['success'], exclude: false });
      notes.push('Only successful transactions are included.');
    }
    // Loan disbursements are bank-initiated credits mirroring sanctioned loan amounts; mixed into
    // customer activity they dominate value and averages. Keep them out unless a category is asked for.
    const includesCategory = filters.some((f) => f.field === 'category' && !f.exclude) || groupBy.includes('category');
    if (!includesCategory) {
      const excluded = filters.find((f) => f.field === 'category' && f.exclude);
      if (!excluded) filters.push({ field: 'category', values: ['loan_disbursement'], exclude: true });
      else if (!excluded.values.includes('loan_disbursement')) excluded.values.push('loan_disbursement');
      notes.push('Loan disbursements are excluded (bank-initiated credits); ask about disbursements to include them.');
    }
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
