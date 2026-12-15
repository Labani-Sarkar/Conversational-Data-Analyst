import type { DimensionId, Filter, IntentResult } from '@cda/shared';
import {
  DIMENSIONS, FILTERS, METRICS, supportsDimension, type Entity, type Measure, type MetricDef, type SemanticContext,
} from '../../registry.js';
import type { IntentProvider } from '../types.js';
import { segment, type Signal, type Unit } from './lexicon.js';
import { isPlural, parseCount, tokenize } from './text.js';
import { parseTime } from './time-parser.js';

/**
 * Deterministic, rule-based provider. It composes intents from concepts found in the
 * question (entity × measure × outcome → metric via the registry's signatures), so
 * paraphrases resolve to the same intent without any question-specific rules.
 */
export function createMockProvider(): IntentProvider {
  return { name: 'mock', parse: async (question, ctx) => interpret(question, ctx) };
}

const SQL_PATTERN = /\bselect\b[\s\S]+\bfrom\b|\b(drop|alter|truncate)\s+table\b|\binsert\s+into\b|\bunion\s+select\b|;\s*--/i;
const FILLERS = new Set(['the', 'a', 'an', 'all', 'their', 'its', 'of', 'our', 'my', 'different', 'various', 'respective']);
const HAS_WORDS = new Set(['with', 'has', 'had', 'have', 'having', 'that', 'saw', 'recorded', 'received', 'got', 'did']);
const LIST_JOINERS = new Set(['and', 'or']);
const COMPARE_WORDS = new Set(['compare', 'comparing', 'versus', 'vs']);
const NOT_IMPLICIT: ReadonlySet<DimensionId> = new Set(['customer', 'month']); // need an explicit cue
const DEFAULT_TOP = 5;
const EXAMPLES = [
  'Approval rate by branch last quarter',
  'Monthly transaction value for SME customers',
  'Top 5 customers by transaction count',
];

type Kind = Signal['kind'];
type SignalOf<K extends Kind> = Extract<Signal, { kind: K }>;

const get = <K extends Kind>(u: Unit | undefined, kind: K): SignalOf<K> | undefined =>
  u?.signals.find((s): s is SignalOf<K> => s.kind === kind);
const all = <K extends Kind>(units: readonly Unit[], kind: K): SignalOf<K>[] =>
  units.flatMap((u) => u.signals.filter((s): s is SignalOf<K> => s.kind === kind));

const isFiller = (u: Unit) =>
  u.signals.length === 0 && u.tokens.length === 1 && (FILLERS.has(u.tokens[0]!) || parseCount(u.tokens[0]) !== null);

function neighbour(units: readonly Unit[], u: number, step: -1 | 1, maxSteps = 3): Unit | undefined {
  for (let j = u + step, n = 0; j >= 0 && j < units.length && n < maxSteps; j += step, n++) {
    if (!isFiller(units[j]!)) return units[j];
  }
  return undefined;
}

const unsupported = (reason: string, suggestions: string[] = EXAMPLES): IntentResult => ({ kind: 'unsupported', reason, suggestions });
const clarify = (question: string, options: string[]): IntentResult => ({ kind: 'clarification', question, options });

type GroupedVia = 'cue' | 'which' | 'rank' | 'with' | 'post';

/** Why a dimension mention means "group by" (or null if it doesn't). */
function groupedVia(units: readonly Unit[], u: number): GroupedVia | null {
  const prev = neighbour(units, u, -1);
  if (get(prev, 'which')) return 'which';
  if (get(prev, 'rank')) return 'rank';
  if (get(prev, 'groupCue') || get(prev, 'rankCue')) return 'cue';
  const next = neighbour(units, u, 1, 2);
  if (get(next, 'postCue')) return 'post';
  if (next && next.signals.length === 0 && HAS_WORDS.has(next.tokens[0]!) && all(units, 'order').length > 0) return 'with';
  return null;
}

// ---------------------------------------------------------------- filters

function extractFilters(units: readonly Unit[]): Filter[] | IntentResult {
  const filters: Filter[] = [];
  let lastNegatedField: string | null = null;

  for (let u = 0; u < units.length; u++) {
    const unit = units[u]!;
    const ambiguous = get(unit, 'ambiguousFilter');
    if (ambiguous) {
      return clarify(
        `By "${unit.tokens.join(' ')}", which ${FILTERS[ambiguous.field].label.toLowerCase()} do you mean?`,
        ambiguous.options.map((o) => o.join(' and ')),
      );
    }
    for (const f of unit.signals.filter((s): s is SignalOf<'filter'> => s.kind === 'filter')) {
      const prev = neighbour(units, u, -1, 2);
      const continuesNegatedList: boolean = prev?.signals.length === 0 && LIST_JOINERS.has(prev.tokens[0]!) && lastNegatedField === f.field;
      const exclude: boolean = !!get(prev, 'negation') || continuesNegatedList;
      lastNegatedField = exclude ? f.field : null;
      const existing = filters.find((x) => x.field === f.field && x.exclude === exclude);
      if (existing) existing.values = [...new Set([...existing.values, ...f.values])];
      else filters.push({ field: f.field, values: [...f.values], exclude });
    }
  }
  return filters;
}

// ---------------------------------------------------------------- metric resolution

function findMetric(entity: Entity, measure: Measure, outcome?: string): MetricDef | undefined {
  return Object.values(METRICS).find(
    (m) => m.entity === entity && m.signature.measure === measure && m.signature.outcome === outcome,
  );
}

/** "how many customers", "number of branches": counting a dimension, not a metric we have. */
function countsADimension(units: readonly Unit[]): boolean {
  return units.some((unit, u) => {
    const m = get(unit, 'measure');
    const next = neighbour(units, u, 1, 2);
    return m?.measure === 'count' && !!get(next, 'dimension');
  });
}

function resolveMetric(
  units: readonly Unit[], filters: readonly Filter[], suffix: string, notes: string[],
): MetricDef | IntentResult {
  const explicit = new Set(all(units, 'entity').map((s) => s.entity));
  const implied = new Set<Entity>();
  for (const f of filters) {
    const entities = FILTERS[f.field].entities;
    if (entities.length === 1) implied.add(entities[0]!);
  }
  const outcomes = new Set(all(units, 'outcome').map((s) => s.outcome));
  if (outcomes.size > 0) implied.add('applications');
  const measures = new Set(all(units, 'measure').map((s) => s.measure));
  const both = ['Applications', 'Transactions'];

  if (explicit.size > 1) return clarify('Applications and transactions are analysed separately. Which one do you want?', both);
  let entity: Entity | undefined = [...explicit][0] ?? (implied.size === 1 ? [...implied][0] : undefined);
  if (!entity && implied.size > 1) return clarify('Your filters mix applications and transactions. Which one do you want?', both);

  if (!entity) {
    if (measures.has('average') || measures.has('value')) {
      entity = 'transactions';
      notes.push('Amounts are measured on transactions.');
    } else if (measures.has('rate')) {
      return clarify('Which rate do you mean?', [`Approval rate${suffix}`, `Rejection rate${suffix}`]);
    } else if (countsADimension(units)) {
      return unsupported('Counting customers, branches or products is not supported yet.', [
        `Application volume${suffix}`, `Transaction count${suffix}`,
      ]);
    } else if (measures.has('count')) {
      return clarify('Do you want to count applications or transactions?', [`Application volume${suffix}`, `Transaction count${suffix}`]);
    } else if (all(units, 'dimension').length > 0 || all(units, 'order').length > 0) {
      // An analytical shape (grouping/ranking) but no metric: ask which one.
      // Filter values or dates alone ("weather in Delhi") are not enough to be in scope.
      return clarify('Which metric would you like to see?', Object.values(METRICS).map((m) => `${m.label}${suffix}`));
    } else {
      return unsupported('I could not find a banking metric in that question.');
    }
  }

  let measure: Measure;
  const outcome = [...outcomes][0];
  if (entity === 'applications') {
    if (outcomes.size > 1) {
      return clarify('I can show one metric at a time. Which one?', measures.has('rate')
        ? [`Approval rate${suffix}`, `Rejection rate${suffix}`]
        : [`Approved applications${suffix}`, `Rejected applications${suffix}`]);
    }
    if ((measures.has('value') || measures.has('average')) && !measures.has('rate')) {
      return unsupported('Application amounts are not in the semantic layer yet. For applications I can report volumes and approval/rejection rates.', [
        `Application volume${suffix}`, `Approval rate${suffix}`, 'Disbursed amount by month',
      ]);
    }
    if (measures.has('rate')) {
      if (!outcome) return clarify('Which rate do you mean?', [`Approval rate${suffix}`, `Rejection rate${suffix}`]);
      measure = 'rate';
    } else {
      measure = 'count';
    }
  } else {
    if (outcome) {
      return unsupported('Approval and rejection apply to applications, not transactions.', [`Approval rate${suffix}`, 'Failed transaction count by category']);
    }
    if (measures.has('rate')) {
      return unsupported('Transaction rates (such as failure rate) are not supported yet.', [`Transaction count${suffix}`, 'Failed transaction count by month']);
    }
    if (measures.has('average')) {
      if (measures.has('count') && !measures.has('value')) {
        return clarify('Do you mean the average transaction value, or transaction counts?', [
          `Average transaction value${suffix}`, `Transaction count${suffix}`,
        ]);
      }
      measure = 'average';
    } else if (measures.has('value') && measures.has('count')) {
      return clarify('I can show one measure at a time: count or value?', [`Transaction count${suffix}`, `Transaction value${suffix}`]);
    } else {
      measure = measures.has('value') ? 'value' : 'count';
    }
  }

  const metric = findMetric(entity, measure, entity === 'applications' ? outcome : undefined);
  if (!metric) return unsupported('That combination of measures is not supported.');
  if (measure === 'count') notes.push(...all(units, 'measure').flatMap((m) => (m.note ? [m.note] : [])));
  return metric;
}

// ---------------------------------------------------------------- unrecognised qualifiers

/** Words that may precede an entity noun without changing which rows are counted. */
const NEUTRAL_MODIFIERS = new Set([
  'each', 'every', 'these', 'those', 'both', 'individual', 'any', 'specific', 'other', 'many', 'most',
  'per', 'which', 'what', 'how', 'unique', 'distinct', 'total', 'overall', 'bank', 'banking',
]);
/** Prepositions and conjunctions end a qualifier ("rate for | women customers", "region and | month"). */
const QUALIFIER_BOUNDARY = new Set([
  'for', 'in', 'from', 'at', 'on', 'with', 'to', 'among', 'across', 'between', 'by', 'and', 'or', 'vs', 'versus',
  'than', 'within', 'over', 'under', 'into', 'about', 'during', 'is', 'are', 'was', 'were',
]);
const SUB_MONTH = new Set(['yesterday', 'today', 'tomorrow', 'tonight', 'day', 'days', 'daily', 'week', 'weeks', 'weekly', 'weekend', 'hour', 'hours', 'hourly']);
const PERIOD = /^(q[1-4]|quarter|quarters|quarterly|h[12]|fy\d{2,4}|(19|20)\d{2})$/;

/**
 * Rejects questions whose meaning depends on words the parser could not use, instead of
 * silently answering a broader question ("approval rate for women customers" is not the
 * overall approval rate).
 */
function unusedQualifier(units: readonly Unit[], consumed: ReadonlySet<number>, metric: MetricDef): IntentResult | null {
  const unknown = (u: Unit | undefined): u is Unit => !!u && u.signals.length === 0 && !consumed.has(u.start) && !isFiller(u);
  const words = (u: Unit) => u.tokens.join(' ');
  const dims = Object.values(DIMENSIONS).filter((d) => supportsDimension(metric.entity, d.id));

  const subMonth = units.find((u) => unknown(u) && SUB_MONTH.has(u.tokens[0]!));
  if (subMonth) {
    return unsupported(`Data is available by month, so I can't answer for "${words(subMonth)}".`, [
      `${metric.label} last month`, `${metric.label} by month`, `${metric.label} last quarter`,
    ]);
  }
  const period = units.find((u) => unknown(u) && PERIOD.test(u.tokens[0]!));
  if (period) {
    return unsupported(
      `I can apply one continuous time range and break results down by month only, so "${words(period)}" couldn't be used.`,
      [`${metric.label} from October to March`, `${metric.label} by month`],
    );
  }
  for (const [i, u] of units.entries()) {
    if (!get(u, 'groupCue')) continue;
    const next = neighbour(units, i, 1, 2);
    if (unknown(next)) {
      return unsupported(
        `I can't break ${metric.label.toLowerCase()} down by "${words(next)}". Available breakdowns: ${dims.map((d) => d.label.toLowerCase()).join(', ')}.`,
        dims.slice(0, 3).map((d) => `${metric.label} by ${d.label.toLowerCase()}`),
      );
    }
  }
  for (const [i, u] of units.entries()) {
    const d = get(u, 'dimension');
    if (!d || d.implicit) continue;
    const qualifier: Unit[] = [];
    for (let j = i - 1; j >= 0 && unknown(units[j]); j--) {
      const word = units[j]!.tokens[0]!;
      if (QUALIFIER_BOUNDARY.has(word)) break;
      if (!NEUTRAL_MODIFIERS.has(word)) qualifier.unshift(units[j]!);
    }
    if (qualifier.length > 0) {
      const filterable = Object.values(FILTERS).filter((f) => f.entities.includes(metric.entity)).map((f) => f.label.toLowerCase());
      return unsupported(
        `I can't narrow ${words(u)} by "${qualifier.map(words).join(' ')}": that isn't in the data. You can filter by ${filterable.join(', ')}.`,
        [`${metric.label} for Retail customers`, `${metric.label} by segment`, `${metric.label} by branch`],
      );
    }
  }
  return null;
}

// ---------------------------------------------------------------- main

export function interpret(question: string, ctx: SemanticContext): IntentResult {
  if (SQL_PATTERN.test(question)) {
    return unsupported('I do not run SQL. Ask in plain language and I will build a safe query from the semantic layer.');
  }
  const tokens = tokenize(question);
  if (tokens.length === 0) return unsupported('Please ask a question about loan applications or transactions.');

  const time = parseTime(tokens, ctx.dataRange);
  const units = segment(tokens, time?.consumed ?? new Set(), ctx);
  const notes = [...(time?.assumptions ?? [])];

  if (all(units, 'mutation').length > 0) return unsupported('This assistant is read-only and cannot change data.');
  const topic = all(units, 'unsupported')[0];
  if (topic) return unsupported(topic.reason);

  const filters = extractFilters(units);
  if (!Array.isArray(filters)) return filters;

  // Grouping
  const groupBy: DimensionId[] = [];
  let primary: { unit: Unit; via: GroupedVia } | null = null;
  let lastGrouped = -1;
  for (const [u, unit] of units.entries()) {
    const d = get(unit, 'dimension');
    if (!d) continue;
    // "by region and month": a dimension listed right after a grouped one is grouped too.
    const listed = lastGrouped === u - 2 && LIST_JOINERS.has(units[u - 1]!.tokens[0]!);
    const via = d.implicit || listed ? 'cue' : groupedVia(units, u);
    if (!via || groupBy.includes(d.dimension)) continue;
    groupBy.push(d.dimension);
    lastGrouped = u;
    if (!d.implicit && !primary) primary = { unit, via };
  }
  // "Retail vs SME": a compared, multi-valued filter becomes a grouping too.
  if (units.some((u) => COMPARE_WORDS.has(u.tokens[0]!))) {
    for (const f of filters) {
      const dim = f.field as DimensionId;
      if (f.values.length > 1 && !f.exclude && dim in DIMENSIONS && !groupBy.includes(dim)) groupBy.push(dim);
    }
  }
  // "branch approval rates": a bare low-cardinality dimension that isn't qualifying a filter value.
  if (groupBy.length === 0) {
    units.forEach((unit, u) => {
      const d = get(unit, 'dimension');
      if (!d || groupBy.length > 0 || NOT_IMPLICIT.has(d.dimension)) return;
      const qualifies = [neighbour(units, u, -1, 1), neighbour(units, u, 1, 1)].some((n) => get(n, 'filter')?.field === d.dimension);
      const counted = get(neighbour(units, u, -1, 2), 'measure')?.measure === 'count';
      if (!qualifies && !counted) groupBy.push(d.dimension);
    });
  }

  const suffix = groupBy.length ? ` by ${groupBy.map((d) => DIMENSIONS[d].label.toLowerCase()).join(' and ')}` : '';
  const metric = resolveMetric(units, filters, suffix, notes);
  if (!('id' in metric)) return metric;
  const unused = unusedQualifier(units, time?.consumed ?? new Set(), metric);
  if (unused) return unused;

  // Sorting and limits
  let direction: 'asc' | 'desc' | null = null;
  let limit: number | null = null;
  const singular = primary !== null && !isPlural(primary.unit.tokens.at(-1)!);
  const rankIdx = units.findIndex((u) => get(u, 'rank'));
  const order = all(units, 'order').at(-1);

  if (rankIdx >= 0) {
    direction = get(units[rankIdx], 'rank')!.direction;
    const n = parseCount(units[rankIdx + 1]?.tokens[0]);
    limit = n ?? (singular ? 1 : DEFAULT_TOP);
    if (n === null && !singular) notes.push(`"Top" without a number shows ${DEFAULT_TOP}.`);
  } else if (order) {
    direction = order.direction;
    const whichIdx = units.findIndex((u) => get(u, 'which'));
    // "which 5 customers …" or a count right before the grouped dimension ("five customers with the largest …").
    const primaryIdx = primary ? units.indexOf(primary.unit) : -1;
    const n = (whichIdx >= 0 ? parseCount(units[whichIdx + 1]?.tokens[0]) : null)
      ?? (primaryIdx > 0 ? parseCount(units[primaryIdx - 1]!.tokens.at(-1)) : null);
    const via = primary?.via;
    if (n !== null) limit = n;
    else if (singular && (via === 'which' || via === 'with')) limit = 1;
  } else if (all(units, 'rankCue').length > 0) {
    direction = 'desc';
  }

  if (direction && groupBy.length === 0) {
    const dims = Object.values(DIMENSIONS).filter((d) => supportsDimension(metric.entity, d.id));
    return clarify(`${direction === 'desc' ? 'Highest' : 'Lowest'} ${metric.label.toLowerCase()} across what?`, dims.map((d) => `${metric.label} by ${d.label.toLowerCase()}`));
  }
  if (groupBy.length > 2) {
    notes.push(`Grouping limited to ${groupBy.slice(0, 2).map((d) => DIMENSIONS[d].label.toLowerCase()).join(' and ')}.`);
    groupBy.length = 2;
  }

  return {
    kind: 'query',
    intent: {
      metric: metric.id,
      groupBy,
      filters,
      timeRange: time?.range ?? null,
      sort: direction ? { by: 'metric', direction } : null,
      limit,
    },
    assumptions: notes,
  };
}
