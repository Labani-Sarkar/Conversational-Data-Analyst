import type { QueryIntent } from '@cda/shared';
import { DIMENSIONS, FILTERS, METRICS, filterValues, type SemanticContext } from './registry.js';
import { formatRange } from './time.js';

/** One-line, human-readable restatement of a query intent (for UI and logs). */
export function describeIntent(intent: QueryIntent, ctx: SemanticContext): string {
  const metric = METRICS[intent.metric];
  const parts = [
    intent.groupBy.length
      ? `${metric.label} by ${intent.groupBy.map((d) => DIMENSIONS[d].label.toLowerCase()).join(' and ')}`
      : metric.label,
  ];
  for (const f of intent.filters) {
    const labels = f.values.map((val) => filterValues(f.field, ctx).find((x) => x.value === val)?.label ?? val);
    parts.push(`${FILTERS[f.field].label} ${f.exclude ? '≠' : '='} ${labels.join(', ')}`);
  }
  parts.push(intent.timeRange ? formatRange(intent.timeRange) : `all data (${formatRange(ctx.dataRange)})`);
  if (intent.sort) {
    const by = intent.sort.by === 'metric' ? metric.label.toLowerCase() : DIMENSIONS[intent.sort.by].label.toLowerCase();
    parts.push(`sorted by ${by} ${intent.sort.direction === 'desc' ? '(high → low)' : '(low → high)'}`);
  }
  if (intent.limit) parts.push(`top ${intent.limit}`);
  return parts.join(' · ');
}
