import type { DimensionId, FilterField, MetricId, MetricUnit, TimeRange } from '@cda/shared';
import type { Db } from '../db/client.js';

/**
 * Semantic layer: the only vocabulary the intent engine understands. Providers map
 * language onto these ids; a compiler (next step) maps ids onto trusted SQL.
 * Synonyms here are provider-agnostic (used by the mock parser and by LLM prompts).
 */

export type Entity = 'applications' | 'transactions';
export type Measure = 'count' | 'value' | 'average' | 'rate';
export type Outcome = 'approved' | 'rejected';
export type Unit = MetricUnit;

export interface MetricDef {
  id: MetricId;
  label: string;
  description: string;
  entity: Entity;
  unit: Unit;
  /** Semantic signature used to compose a metric from concepts (entity × measure × outcome). */
  signature: { measure: Measure; outcome?: Outcome };
  synonyms: readonly string[];
  /** Defined only over successful transactions (failed/pending/reversed carry no settled value). */
  successfulOnly?: boolean;
}

export const METRICS: Record<MetricId, MetricDef> = {
  application_count: {
    id: 'application_count', label: 'Application volume', entity: 'applications', unit: 'count',
    description: 'Number of loan/card applications received.',
    signature: { measure: 'count' }, synonyms: ['application volume', 'number of applications', 'applications received'],
  },
  approved_count: {
    id: 'approved_count', label: 'Approved applications', entity: 'applications', unit: 'count',
    description: 'Applications with status approved or disbursed.',
    signature: { measure: 'count', outcome: 'approved' }, synonyms: ['approvals', 'sanctioned applications'],
  },
  rejected_count: {
    id: 'rejected_count', label: 'Rejected applications', entity: 'applications', unit: 'count',
    description: 'Applications with status rejected.',
    signature: { measure: 'count', outcome: 'rejected' }, synonyms: ['rejections', 'declined applications'],
  },
  approval_rate: {
    id: 'approval_rate', label: 'Approval rate', entity: 'applications', unit: 'percent',
    description: 'Approved ÷ decided (approved + disbursed + rejected); open and withdrawn applications excluded.',
    signature: { measure: 'rate', outcome: 'approved' }, synonyms: ['approval ratio', 'share approved', 'acceptance rate'],
  },
  rejection_rate: {
    id: 'rejection_rate', label: 'Rejection rate', entity: 'applications', unit: 'percent',
    description: 'Rejected ÷ decided (approved + disbursed + rejected).',
    signature: { measure: 'rate', outcome: 'rejected' }, synonyms: ['decline rate', 'share rejected'],
  },
  transaction_count: {
    id: 'transaction_count', label: 'Transaction count', entity: 'transactions', unit: 'count',
    description: 'Number of transactions (successful only unless a status is specified).',
    signature: { measure: 'count' }, synonyms: ['number of transactions', 'transaction volume'],
  },
  transaction_value: {
    id: 'transaction_value', label: 'Transaction value', entity: 'transactions', unit: 'paise',
    description: 'Total amount of successful transactions.',
    signature: { measure: 'value' }, synonyms: ['total transaction value', 'amount transacted'], successfulOnly: true,
  },
  average_transaction_value: {
    id: 'average_transaction_value', label: 'Average transaction value', entity: 'transactions', unit: 'paise',
    description: 'Mean amount per successful transaction.',
    signature: { measure: 'average' }, synonyms: ['average ticket size', 'mean transaction amount'], successfulOnly: true,
  },
};

export interface DimensionDef {
  id: DimensionId;
  label: string;
  description: string;
  entities: readonly Entity[];
  /** High-cardinality dimensions get a default row limit. */
  cardinality: 'low' | 'high';
  synonyms: readonly string[];
}

const BOTH: readonly Entity[] = ['applications', 'transactions'];

export const DIMENSIONS: Record<DimensionId, DimensionDef> = {
  branch: {
    id: 'branch', label: 'Branch', entities: BOTH, cardinality: 'low',
    description: 'Applications: sourcing branch. Transactions: customer home branch.',
    synonyms: ['branch', 'location', 'city', 'office'],
  },
  region: { id: 'region', label: 'Region', entities: BOTH, cardinality: 'low', description: 'Branch region.', synonyms: ['region', 'zone', 'geography'] },
  customer: { id: 'customer', label: 'Customer', entities: BOTH, cardinality: 'high', description: 'Individual customer.', synonyms: ['customer', 'client', 'borrower', 'account holder'] },
  segment: {
    id: 'segment', label: 'Segment', entities: BOTH, cardinality: 'low', description: 'Retail, SME or Corporate.',
    synonyms: ['segment', 'customer segment', 'customer type', 'customer category', 'business line'],
  },
  month: { id: 'month', label: 'Month', entities: BOTH, cardinality: 'low', description: 'Calendar month.', synonyms: ['month', 'period'] },
  product: {
    id: 'product', label: 'Product', entities: ['applications'], cardinality: 'low', description: 'Loan/card product applied for.',
    synonyms: ['product', 'product type', 'loan type', 'loan product'],
  },
  category: {
    id: 'category', label: 'Transaction category', entities: ['transactions'], cardinality: 'low', description: 'UPI, NEFT, card, cash, EMI, etc.',
    synonyms: ['transaction category', 'transaction type', 'payment type', 'payment mode', 'category'],
  },
};

export interface FilterValueDef {
  value: string;
  label: string;
  synonyms: readonly string[];
}

export interface FilterDef {
  field: FilterField;
  label: string;
  entities: readonly Entity[];
  /** Static values, or 'branches' to resolve from the data catalog. */
  values: readonly FilterValueDef[] | 'branches';
}

const v = (value: string, label: string, ...synonyms: string[]): FilterValueDef => ({ value, label, synonyms });

export const FILTERS: Record<FilterField, FilterDef> = {
  segment: {
    field: 'segment', label: 'Segment', entities: BOTH,
    values: [
      v('Retail', 'Retail', 'retail', 'individual', 'consumer'),
      v('SME', 'SME', 'sme', 'msme', 'small business', 'small and medium'),
      v('Corporate', 'Corporate', 'corporate', 'large corporate', 'enterprise', 'wholesale'),
    ],
  },
  branch: { field: 'branch', label: 'Branch', entities: BOTH, values: 'branches' },
  region: {
    field: 'region', label: 'Region', entities: BOTH,
    values: [
      v('North', 'North', 'north', 'northern'), v('South', 'South', 'south', 'southern'),
      v('East', 'East', 'east', 'eastern'), v('West', 'West', 'west', 'western'),
    ],
  },
  product: {
    field: 'product', label: 'Product', entities: ['applications'],
    values: [
      v('home_loan', 'Home loan', 'home loan', 'housing loan', 'mortgage'),
      v('personal_loan', 'Personal loan', 'personal loan'),
      v('auto_loan', 'Auto loan', 'auto loan', 'car loan', 'vehicle loan'),
      v('gold_loan', 'Gold loan', 'gold loan'),
      v('credit_card', 'Credit card', 'credit card'),
      v('business_loan', 'Business loan', 'business loan', 'msme loan'),
      v('working_capital', 'Working capital', 'working capital', 'cash credit'),
      v('term_loan', 'Term loan', 'term loan'),
      v('overdraft', 'Overdraft', 'overdraft', 'od facility'),
    ],
  },
  category: {
    field: 'category', label: 'Transaction category', entities: ['transactions'],
    values: [
      v('salary_credit', 'Salary credit', 'salary', 'salary credit', 'payroll'),
      v('cash_deposit', 'Cash deposit', 'cash deposit', 'deposit'),
      v('cash_withdrawal', 'Cash withdrawal', 'cash withdrawal', 'withdrawal', 'atm withdrawal'),
      v('upi_payment', 'UPI', 'upi', 'upi payment'),
      v('card_payment', 'Card payment', 'card payment', 'card transaction', 'card spend', 'debit card'),
      v('bill_payment', 'Bill payment', 'bill payment', 'utility bill'),
      v('neft_transfer', 'NEFT', 'neft'),
      v('rtgs_transfer', 'RTGS', 'rtgs'),
      v('imps_transfer', 'IMPS', 'imps'),
      v('loan_disbursement', 'Loan disbursement', 'loan disbursement', 'disbursement'),
      v('emi_payment', 'EMI', 'emi', 'loan repayment', 'repayment', 'instalment', 'installment'),
      v('interest_credit', 'Interest credit', 'interest credit'),
      v('service_charge', 'Service charge', 'service charge', 'fee', 'bank charge'),
    ],
  },
  direction: {
    field: 'direction', label: 'Direction', entities: ['transactions'],
    values: [
      v('credit', 'Credit (inflow)', 'credit', 'inflow', 'incoming', 'inward', 'money in'),
      v('debit', 'Debit (outflow)', 'debit', 'outflow', 'outgoing', 'outward', 'money out'),
    ],
  },
  transaction_status: {
    field: 'transaction_status', label: 'Transaction status', entities: ['transactions'],
    values: [
      v('success', 'Successful', 'successful', 'success', 'completed'),
      v('failed', 'Failed', 'failed', 'failure', 'unsuccessful', 'declined transaction', 'declined payment'),
      v('pending', 'Pending', 'pending transaction', 'in flight'),
      v('reversed', 'Reversed', 'reversed', 'reversal', 'refunded'),
    ],
  },
  application_status: {
    field: 'application_status', label: 'Application status', entities: ['applications'],
    values: [
      v('submitted', 'Submitted', 'newly submitted'),
      v('under_review', 'Under review', 'under review', 'in review'),
      v('approved', 'Approved (not yet disbursed)', 'approved but not disbursed'),
      v('rejected', 'Rejected', 'rejected status'),
      v('disbursed', 'Disbursed', 'disbursed'),
      v('withdrawn', 'Withdrawn', 'withdrawn', 'cancelled', 'canceled'),
    ],
  },
};

/** Historical/alternate city names users commonly type. */
const CITY_ALIASES: Record<string, readonly string[]> = {
  Mumbai: ['bombay'], Bengaluru: ['bangalore'], Chennai: ['madras'], Kolkata: ['calcutta'], 'New Delhi': ['delhi'],
};

// ---------------------------------------------------------------- runtime catalog (from data)

export interface BranchInfo {
  code: string;
  name: string;
  city: string;
  region: string;
}

export interface SemanticContext {
  branches: readonly BranchInfo[];
  /** Months covered by the data; relative dates are anchored to `dataRange.to`. */
  dataRange: TimeRange;
}

export function loadSemanticContext(db: Db): SemanticContext {
  const branches = db.prepare('SELECT branch_code AS code, name, city, region FROM branches ORDER BY id').all() as unknown as BranchInfo[];
  const range = db
    .prepare(
      `SELECT MIN(m) AS "from", MAX(m) AS "to" FROM (
         SELECT substr(applied_on, 1, 7) AS m FROM applications
         UNION ALL SELECT substr(txn_at, 1, 7) FROM transactions)`,
    )
    .get() as { from: string | null; to: string | null };
  if (!range.from || !range.to) throw new Error('Semantic context needs data: seed the database first');
  return { branches, dataRange: { from: range.from, to: range.to } };
}

export function filterValues(field: FilterField, ctx: SemanticContext): readonly FilterValueDef[] {
  const def = FILTERS[field];
  if (def.values !== 'branches') return def.values;
  return ctx.branches.map((b) =>
    v(b.code, `${b.name} (${b.code})`, b.code.toLowerCase(), b.city.toLowerCase(), b.name.toLowerCase(), ...(CITY_ALIASES[b.city] ?? [])),
  );
}

export const supportsDimension = (entity: Entity, dim: DimensionId) => DIMENSIONS[dim].entities.includes(entity);
export const supportsFilter = (entity: Entity, field: FilterField) => FILTERS[field].entities.includes(entity);
export const metricsFor = (entity: Entity) => Object.values(METRICS).filter((m) => m.entity === entity);
