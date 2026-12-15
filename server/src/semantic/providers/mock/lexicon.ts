import { FILTER_FIELDS, type DimensionId, type FilterField } from '@cda/shared';
import { DIMENSIONS, filterValues, type Entity, type Measure, type Outcome, type SemanticContext } from '../../registry.js';
import { stem, tokenize } from './text.js';

/**
 * Concept lexicon. Phrases map to *signals* (entity, measure, outcome, dimension, filter,
 * grouping/sorting cues…), never to whole questions. Dimension and filter vocabulary
 * comes from the semantic registry; the rest is general analytical language.
 */
export type Signal =
  | { kind: 'entity'; entity: Entity }
  | { kind: 'measure'; measure: Measure; note?: string }
  | { kind: 'outcome'; outcome: Outcome }
  | { kind: 'dimension'; dimension: DimensionId; implicit?: boolean }
  | { kind: 'filter'; field: FilterField; values: readonly string[] }
  | { kind: 'ambiguousFilter'; field: FilterField; phrase: string; options: readonly (readonly string[])[] }
  | { kind: 'groupCue' } // precedes a dimension: by, per, each, across
  | { kind: 'postCue' } // follows a dimension: wise, level, breakdown
  | { kind: 'which' }
  | { kind: 'order'; direction: 'asc' | 'desc' }
  | { kind: 'rank'; direction: 'asc' | 'desc' } // top / bottom (+ optional N)
  | { kind: 'rankCue' } // rank, sort
  | { kind: 'negation' }
  | { kind: 'unsupported'; reason: string }
  | { kind: 'mutation' };

export interface Entry {
  phrase: readonly string[]; // stemmed tokens
  signals: readonly Signal[];
}

const entry = (phrase: string, ...signals: Signal[]): Entry => ({ phrase: tokenize(phrase).map(stem), signals });
const many = (phrases: readonly string[], ...signals: Signal[]) => phrases.map((p) => entry(p, ...signals));

const VOLUME_NOTE = '"Volume" read as a count, not a rupee value.';

const UNSUPPORTED_TOPICS: readonly [readonly string[], string][] = [
  [['profit', 'profitability', 'revenue', 'income', 'interest income', 'margin', 'nim', 'roi', 'return on'], 'Profitability and revenue are not in the dataset.'],
  [['npa', 'non performing', 'default', 'delinquency', 'overdue', 'bad loan', 'write off'], 'Loan repayment performance (NPAs, defaults) is not tracked; only applications and transactions are.'],
  [['balance', 'account balance', 'casa'], 'Account balances are not in the dataset.'],
  [['churn', 'attrition', 'retention'], 'Customer churn is not modelled in the dataset.'],
  [['credit score', 'cibil', 'credit rating'], 'Credit scores are not in the dataset.'],
  [['interest rate', 'tenure', 'loan term'], 'Loan pricing and tenure are not in the dataset.'],
  [['forecast', 'predict', 'prediction', 'projection', 'project', 'next month', 'next quarter', 'next year', 'will', 'expect', 'estimate'], 'I can only report on historical data, not forecasts.'],
  [['why', 'reason', 'cause', 'root cause'], 'I can report what happened, but not explain causes.'],
  [['email', 'phone', 'mobile number', 'contact', 'address', 'pan number', 'pan card', 'aadhaar', 'password'], 'Personal contact and identity details are not available.'],
  [['employee', 'staff', 'headcount', 'relationship manager'], 'Staff data is not in the dataset.'],
];

const CONCEPTS: readonly Entry[] = [
  // Entities
  ...many(['application', 'loan application', 'credit application', 'loan request', 'app', 'loan'], { kind: 'entity', entity: 'applications' }),
  ...many(['transaction', 'txn', 'payment', 'transfer'], { kind: 'entity', entity: 'transactions' }),

  // Measures
  ...many(['count', 'number', 'number of', 'how many', 'no of', 'total number', 'tally', 'quantity'], { kind: 'measure', measure: 'count' }),
  entry('volume', { kind: 'measure', measure: 'count', note: VOLUME_NOTE }),
  ...many(['value', 'amount', 'sum', 'worth', 'how much', 'rupee', 'money', 'turnover', 'throughput', 'total value', 'total amount'], { kind: 'measure', measure: 'value' }),
  ...many(['average', 'avg', 'mean', 'typical', 'ticket size', 'average ticket'], { kind: 'measure', measure: 'average' }),
  ...many(['rate', 'ratio', 'percent', 'percentage', 'share', 'proportion', 'fraction'], { kind: 'measure', measure: 'rate' }),
  ...many(['spend', 'spending', 'spent', 'outgo'], { kind: 'measure', measure: 'value' }, { kind: 'filter', field: 'direction', values: ['debit'] }),
  ...many(['disbursed amount', 'amount disbursed', 'disbursed value', 'disbursal'], { kind: 'measure', measure: 'value' }, { kind: 'filter', field: 'category', values: ['loan_disbursement'] }),

  // Outcomes
  ...many(['approved', 'approval', 'approve', 'sanction', 'sanctioned', 'accepted', 'acceptance', 'granted'], { kind: 'outcome', outcome: 'approved' }),
  ...many(['rejected', 'rejection', 'reject', 'declined', 'decline', 'denied', 'denial', 'turned down', 'refused', 'refusal'], { kind: 'outcome', outcome: 'rejected' }),

  // Application status phrases that need several values
  ...many(['pending application', 'open application', 'in progress'], { kind: 'filter', field: 'application_status', values: ['submitted', 'under_review'] }),

  // Ambiguous segment wording
  ...many(['business', 'business customer', 'commercial', 'company', 'firm'], {
    kind: 'ambiguousFilter', field: 'segment', phrase: 'business customers', options: [['SME'], ['Corporate'], ['SME', 'Corporate']],
  }),

  // Grouping
  ...many(['by', 'per', 'each', 'every', 'across', 'for each', 'for every', 'among', 'compare', 'comparing', 'versus', 'vs'], { kind: 'groupCue' }),
  ...many(['wise', 'level', 'breakdown', 'split', 'distribution', 'comparison', 'ranking'], { kind: 'postCue' }),
  ...many(['monthly', 'month on month', 'mom', 'trend', 'trending', 'over time', 'time series'], { kind: 'dimension', dimension: 'month', implicit: true }),
  ...many(['which', 'what', 'who'], { kind: 'which' }),

  // Sorting / ranking
  ...many(['highest', 'most', 'best', 'largest', 'biggest', 'maximum', 'max', 'greatest', 'leading', 'peak', 'strongest', 'descending'], { kind: 'order', direction: 'desc' }),
  ...many(['lowest', 'least', 'fewest', 'worst', 'smallest', 'minimum', 'min', 'weakest', 'ascending'], { kind: 'order', direction: 'asc' }),
  entry('top', { kind: 'rank', direction: 'desc' }),
  entry('bottom', { kind: 'rank', direction: 'asc' }),
  ...many(['rank', 'ranked', 'sort', 'sorted', 'order by', 'ordered by'], { kind: 'rankCue' }),

  // Negation
  ...many(['excluding', 'exclude', 'except', 'other than', 'apart from', 'not', 'non', 'without', 'excl'], { kind: 'negation' }),

  // Out of scope
  ...UNSUPPORTED_TOPICS.flatMap(([phrases, reason]) => many(phrases, { kind: 'unsupported', reason })),
  ...many(['delete', 'drop', 'truncate', 'insert', 'update', 'alter', 'remove', 'modify', 'overwrite'], { kind: 'mutation' }),
];

const cache = new WeakMap<SemanticContext, Map<string, Entry[]>>();

/** Lexicon indexed by first stemmed token, longest phrases first. */
export function lexiconFor(ctx: SemanticContext): Map<string, Entry[]> {
  const hit = cache.get(ctx);
  if (hit) return hit;

  const entries: Entry[] = [...CONCEPTS];
  for (const dim of Object.values(DIMENSIONS)) entries.push(...many(dim.synonyms, { kind: 'dimension', dimension: dim.id }));
  for (const field of FILTER_FIELDS) {
    for (const val of filterValues(field, ctx)) entries.push(...many(val.synonyms, { kind: 'filter', field, values: [val.value] }));
  }

  const index = new Map<string, Entry[]>();
  for (const e of entries) {
    const key = e.phrase[0];
    if (!key) continue;
    index.set(key, [...(index.get(key) ?? []), e]);
  }
  for (const list of index.values()) list.sort((a, b) => b.phrase.length - a.phrase.length);
  cache.set(ctx, index);
  return index;
}

/** A matched phrase (with signals) or a raw, unmatched token. */
export interface Unit {
  start: number;
  tokens: readonly string[];
  signals: readonly Signal[];
}

/** Greedy longest-match segmentation over tokens not already consumed (e.g. by the time parser). */
export function segment(tokens: readonly string[], consumed: ReadonlySet<number>, ctx: SemanticContext): Unit[] {
  const index = lexiconFor(ctx);
  const stems = tokens.map(stem);
  const units: Unit[] = [];
  let i = 0;
  while (i < tokens.length) {
    if (consumed.has(i)) {
      units.push({ start: i, tokens: [tokens[i]!], signals: [] });
      i++;
      continue;
    }
    const match = (index.get(stems[i]!) ?? []).find((e) =>
      e.phrase.every((p, k) => stems[i + k] === p && !consumed.has(i + k)),
    );
    const length = match?.phrase.length ?? 1;
    units.push({ start: i, tokens: tokens.slice(i, i + length), signals: match?.signals ?? [] });
    i += length;
  }
  return units;
}
