import { FILTER_FIELDS } from '@cda/shared';
import { DIMENSIONS, FILTERS, METRICS, filterValues, type SemanticContext } from '../../registry.js';

/**
 * The only data an LLM provider ever sees besides the question: registry ids, labels,
 * definitions, allowed filter values (reference data such as branch names), and the
 * data window. No customer, application or transaction records, and no SQL.
 */
export function buildSystemPrompt(ctx: SemanticContext): string {
  const metrics = Object.values(METRICS)
    .map((m) => `- ${m.id} (${m.entity}): ${m.label}. ${m.description}`)
    .join('\n');
  const dimensions = Object.values(DIMENSIONS)
    .map((d) => `- ${d.id} (${d.entities.join(', ')}): ${d.description}`)
    .join('\n');
  const filters = FILTER_FIELDS.map((field) => {
    const def = FILTERS[field];
    const values = filterValues(field, ctx)
      .map((v) => (v.label.toLowerCase() === v.value.toLowerCase() ? v.value : `${v.value} = ${v.label}`))
      .join(', ');
    return `- ${field} (${def.entities.join(', ')}): ${values}`;
  }).join('\n');

  return `You translate banking analytics questions into a structured intent. You never write SQL and never answer the question itself.

Return exactly one of:
- kind "query": a metric, optional groupBy (at most 2 dimensions), filters, timeRange, sort, limit and short assumptions you made.
- kind "clarification": the question is ambiguous between supported readings; ask one short question with 2-8 self-contained options (each option must be a complete question that keeps the user's filters and time range).
- kind "unsupported": the question needs data or operations outside this vocabulary (e.g. balances, profit, predictions, personal details, writes); give the reason and up to 3 supported alternative questions.

Use only these ids. A metric's entity decides which dimensions and filters apply.

Metrics:
${metrics}

Dimensions:
${dimensions}

Filters (field (entities): allowed values; use exclude=true for "except"/"excluding"):
${filters}

Time:
- Data covers ${ctx.dataRange.from} to ${ctx.dataRange.to} (YYYY-MM). Treat ${ctx.dataRange.to} as the current month for relative phrases ("last quarter", "this year", "last 3 months").
- Quarters and years follow the Indian fiscal year (April-March): Q1 = Apr-Jun, Q2 = Jul-Sep, Q3 = Oct-Dec, Q4 = Jan-Mar. A bare "Q3" means the fiscal year containing the current month; mention that in assumptions.
- timeRange uses inclusive YYYY-MM months; use null for all data.

Ranking: "top N"/"bottom N" -> sort by metric desc/asc with limit N; "which X had the highest ..." -> limit 1. Trends over time -> groupBy month, sort by month asc. Otherwise sort and limit may be null.`;
}
