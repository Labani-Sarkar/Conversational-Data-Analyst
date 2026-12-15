import { addDays, daysBetween, FY_END, FY_MONTHS, FY_START, isoDate, pad, timestamp, type Month } from './calendar.js';
import { allocate, Rng } from './random.js';
import {
  APPLICATION_CHANNELS, APPLICATION_SEASONALITY, APPLICATIONS_BY_SEGMENT, APPROVAL_POLICY, BRANCHES,
  CATEGORY_MIX, CHANNEL_HOURS, CORPORATE_NAME_KINDS, CORPORATE_NAME_PREFIXES, CUSTOMER_STATUS_MIX,
  CUSTOMERS_BY_SEGMENT, DISBURSAL_LAG_DAYS, DISBURSEMENT_HOURS, EARLIEST_ONBOARDING, EMI_DEBIT_DAYS,
  EMI_MIN_GAP_DAYS, FIRST_NAMES, HOME_BRANCH_SOURCING, KYC_VERIFIED_RATE, LAST_NAMES, MONTHLY_GROWTH,
  NEW_CUSTOMER_SHARE, NOT_TAKEN_UP_RATE, PENDING_WINDOW_DAYS, PRODUCT_MIX, PRODUCT_SEASONALITY, PRODUCTS,
  RISK_APPROVAL_FACTOR, RISK_MIX, SEGMENTS, SME_NAME_KINDS, SME_NAME_PREFIXES, SME_SUFFIXES,
  TOTAL_TRANSACTIONS, TXN_OUTCOME_RATES, TXN_SEASONALITY, TXN_SEGMENT_SHARE, WITHDRAWAL_RATE,
  type ApplicationChannel, type ApplicationStatus, type CategorySpec, type CustomerStatus, type Direction,
  type KycStatus, type Product, type Region, type RiskRating, type Segment, type TxnCategory, type TxnChannel,
  type TxnStatus,
} from './reference.js';

// ---------------------------------------------------------------- row types (mirror the DB columns)

export type BranchRow = {
  id: number; branch_code: string; ifsc: string; name: string; city: string; state: string;
  region: Region; opened_on: string;
};
export type CustomerRow = {
  id: number; customer_code: string; full_name: string; segment: Segment; home_branch_id: number;
  kyc_status: KycStatus; risk_rating: RiskRating; status: CustomerStatus; onboarded_on: string;
};
export type ApplicationRow = {
  id: number; application_ref: string; customer_id: number; branch_id: number; product: Product;
  channel: ApplicationChannel; requested_amount_paise: number; approved_amount_paise: number | null;
  status: ApplicationStatus; applied_on: string; decided_on: string | null;
};
export type TransactionRow = {
  id: number; txn_ref: string; customer_id: number; application_id: number | null; category: TxnCategory;
  direction: Direction; channel: TxnChannel; amount_paise: number; status: TxnStatus; txn_at: string;
};
export interface Dataset {
  branches: BranchRow[];
  customers: CustomerRow[];
  applications: ApplicationRow[];
  transactions: TransactionRow[];
}

export const DEFAULT_SEED = 20250401;

// ---------------------------------------------------------------- internal working types

interface CustomerGen { row: CustomerRow; activity: number }
interface ApplicationGen { row: ApplicationRow; segment: Segment; disbursedOn: string | null; emiPaise: number | null }
type ApplicationDraft = Omit<ApplicationGen, 'row'> & { row: Omit<ApplicationRow, 'id' | 'application_ref'> };
type TxnDraft = Omit<TransactionRow, 'id' | 'txn_ref'>;

// ---------------------------------------------------------------- helpers

const withGrowth = (weights: readonly number[]) => weights.map((w, i) => w * (1 + MONTHLY_GROWTH * i));
const monthAt = (i: number): Month => FY_MONTHS[i]!;
const randomDay = (rng: Rng, m: Month) => isoDate(m.year, m.month, rng.int(1, m.days));
const randomTime = (rng: Rng, date: string, [from, to]: readonly [number, number]) =>
  timestamp(date, rng.int(from, to), rng.int(0, 59), rng.int(0, 59));

/** Log-uniform amount in [min, max] rupees, rounded to `step` rupees, returned in paise. */
function amountPaise(rng: Rng, [min, max]: readonly [number, number], step: number): number {
  const stepPaise = Math.round(step * 100);
  const rounded = Math.round((rng.logUniform(min, max) * 100) / stepPaise) * stepPaise;
  return Math.min(max * 100, Math.max(min * 100, rounded));
}

/** Standard reducing-balance EMI, rounded to the rupee. */
function emiPaise(principalPaise: number, annualRatePct: number, months: number): number {
  const r = annualRatePct / 1200;
  const growth = (1 + r) ** months;
  return Math.round(((principalPaise / 100) * r * growth) / (growth - 1)) * 100;
}

function productSpec(product: Product, segment: Segment) {
  const spec = PRODUCTS[product].segments[segment];
  if (!spec) throw new Error(`${product} is not offered to ${segment}`);
  return spec;
}

// ---------------------------------------------------------------- generators

function generateBranches(): BranchRow[] {
  return BRANCHES.map((b, i) => ({
    id: i + 1, branch_code: b.code, ifsc: b.ifsc, name: b.name, city: b.city, state: b.state,
    region: b.region, opened_on: b.openedOn,
  }));
}

function businessName(rng: Rng, segment: Segment, used: Set<string>): string {
  for (;;) {
    const name =
      segment === 'SME'
        ? `${rng.pick(SME_NAME_PREFIXES)} ${rng.pick(SME_NAME_KINDS)} ${rng.pick(SME_SUFFIXES)}`
        : `${rng.pick(CORPORATE_NAME_PREFIXES)} ${rng.pick(CORPORATE_NAME_KINDS)} Ltd`;
    if (!used.has(name)) {
      used.add(name);
      return name;
    }
  }
}

function generateCustomers(rng: Rng): CustomerGen[] {
  const segments = rng.shuffle(SEGMENTS.flatMap((s) => Array<Segment>(CUSTOMERS_BY_SEGMENT[s]).fill(s)));
  const usedNames = new Set<string>();
  const lastPreWindowDay = addDays(FY_START, -1);

  return segments.map((segment, i) => {
    const branchIdx = rng.weighted(
      BRANCHES.map((b, idx) => [idx, segment === 'Corporate' && !b.metro ? 0 : b.weight] as const),
    );
    const branch = BRANCHES[branchIdx]!;
    const isNew = segment !== 'Corporate' && rng.chance(NEW_CUSTOMER_SHARE);
    const earliest = branch.openedOn > EARLIEST_ONBOARDING ? branch.openedOn : EARLIEST_ONBOARDING;
    const onboardedOn = isNew
      ? addDays(FY_START, rng.int(0, daysBetween(FY_START, FY_END)))
      : addDays(earliest, rng.int(0, daysBetween(earliest, lastPreWindowDay)));
    const kyc: KycStatus = rng.chance(KYC_VERIFIED_RATE) ? 'verified' : isNew ? 'pending' : 'expired';
    const status: CustomerStatus = isNew || segment === 'Corporate' ? 'active' : rng.weighted(CUSTOMER_STATUS_MIX);
    const fullName =
      segment === 'Retail' ? `${rng.pick(FIRST_NAMES)} ${rng.pick(LAST_NAMES)}` : businessName(rng, segment, usedNames);

    const id = i + 1;
    return {
      row: {
        id, customer_code: `CUST${pad(id, 5)}`, full_name: fullName, segment, home_branch_id: branchIdx + 1,
        kyc_status: kyc, risk_rating: rng.weighted(RISK_MIX[segment]), status, onboarded_on: onboardedOn,
      },
      activity: rng.logUniform(0.3, 3), // some customers transact far more than others
    };
  });
}

interface Decision {
  status: ApplicationStatus;
  decidedOn: string | null;
  approvedPaise: number | null;
  disbursedOn: string | null;
}

function decide(
  rng: Rng, customer: CustomerRow, product: Product, appliedOn: string, monthIdx: number, requestedPaise: number,
): Decision {
  const segment = customer.segment;
  const [tatMin, tatMax] = productSpec(product, segment).tatDays;
  const decidedOn = addDays(appliedOn, rng.int(tatMin, tatMax));
  const open = { decidedOn: null, approvedPaise: null, disbursedOn: null };

  if (decidedOn > FY_END) {
    return { ...open, status: daysBetween(appliedOn, FY_END) <= 3 ? 'submitted' : 'under_review' };
  }
  if (rng.chance(WITHDRAWAL_RATE[segment])) return { ...open, status: 'withdrawn', decidedOn };

  const spec = PRODUCTS[product];
  const approvalProbability =
    customer.kyc_status !== 'verified'
      ? 0
      : Math.min(0.97, spec.baseApproval * RISK_APPROVAL_FACTOR[customer.risk_rating] * (APPROVAL_POLICY[product]?.[monthIdx] ?? 1));
  if (!rng.chance(approvalProbability)) return { ...open, status: 'rejected', decidedOn };

  // Sanctioned amount: full for cards/gold, otherwise 70–100% of the ask.
  const stepPaise = requestedPaise >= 1e9 ? 1e7 : 1e5; // ₹1 lakh / ₹1,000
  const approvedPaise =
    product === 'credit_card' || product === 'gold_loan'
      ? requestedPaise
      : Math.min(requestedPaise, Math.max(stepPaise, Math.round((requestedPaise * (0.7 + rng.next() * 0.3)) / stepPaise) * stepPaise));

  if (!spec.disburses) return { status: 'approved', decidedOn, approvedPaise, disbursedOn: null };

  const [lagMin, lagMax] = product === 'gold_loan' ? [0, 0] : DISBURSAL_LAG_DAYS[segment];
  const disbursedOn = addDays(decidedOn, rng.int(lagMin, lagMax));
  if (disbursedOn > FY_END || rng.chance(NOT_TAKEN_UP_RATE)) {
    return { status: 'approved', decidedOn, approvedPaise, disbursedOn: null };
  }
  return { status: 'disbursed', decidedOn, approvedPaise, disbursedOn };
}

function generateApplications(rng: Rng, customers: readonly CustomerGen[]): ApplicationGen[] {
  const drafts: ApplicationDraft[] = [];

  for (const segment of SEGMENTS) {
    const segmentCustomers = customers.filter((c) => c.row.segment === segment && c.row.status === 'active');
    const perMonth = allocate(APPLICATIONS_BY_SEGMENT[segment], withGrowth(APPLICATION_SEASONALITY[segment]));

    perMonth.forEach((count, monthIdx) => {
      for (let k = 0; k < count; k++) {
        const appliedOn = randomDay(rng, monthAt(monthIdx));
        const pool = segmentCustomers.filter((c) => c.row.onboarded_on <= appliedOn);
        const customer = rng.weighted(pool.map((c) => [c, c.activity] as const)).row;
        const product = rng.weighted(
          PRODUCT_MIX[segment].map(([p, w]) => [p, w * (PRODUCT_SEASONALITY[p]?.[monthIdx] ?? 1)] as const),
        );
        const { amount } = productSpec(product, segment);
        const requestedPaise = amountPaise(rng, amount, amount[0] >= 10_000_000 ? 100_000 : 1_000);
        const channel = rng.weighted(APPLICATION_CHANNELS[segment]);
        const branchId = rng.chance(HOME_BRANCH_SOURCING) ? customer.home_branch_id : rng.int(1, BRANCHES.length);
        const d = decide(rng, customer, product, appliedOn, monthIdx, requestedPaise);
        const emiTerms = PRODUCTS[product].emi;

        drafts.push({
          segment,
          disbursedOn: d.disbursedOn,
          emiPaise: d.disbursedOn && emiTerms ? emiPaise(d.approvedPaise!, emiTerms.annualRatePct, emiTerms.tenureMonths) : null,
          row: {
            customer_id: customer.id, branch_id: branchId, product, channel, requested_amount_paise: requestedPaise,
            approved_amount_paise: d.approvedPaise, status: d.status, applied_on: appliedOn, decided_on: d.decidedOn,
          },
        });
      }
    });
  }

  // Chronological ids/refs, like a real loan origination system.
  return drafts
    .sort((a, b) => a.row.applied_on.localeCompare(b.row.applied_on))
    .map((d, i) => ({
      ...d,
      row: { id: i + 1, application_ref: `APP-${d.row.applied_on.slice(0, 7).replace('-', '')}-${pad(i + 1, 4)}`, ...d.row },
    }));
}

function txnStatus(rng: Rng, category: TxnCategory, date: string): TxnStatus {
  const rates = TXN_OUTCOME_RATES[category];
  if (!rates) return 'success';
  const r = rng.next();
  if (r < rates.failed) return 'failed';
  if (r < rates.failed + rates.reversed) return 'reversed';
  if (r < rates.failed + rates.reversed + rates.pending) {
    return daysBetween(date, FY_END) < PENDING_WINDOW_DAYS ? 'pending' : 'success';
  }
  return 'success';
}

function generateTxn(
  rng: Rng, segment: Segment, month: Month, customers: readonly CustomerGen[], emiLoans: readonly ApplicationGen[],
): TxnDraft {
  let spec: CategorySpec = rng.weighted(CATEGORY_MIX[segment].map((s) => [s, s.weight] as const));

  if (spec.category === 'emi_payment') {
    const date = isoDate(month.year, month.month, rng.pick(EMI_DEBIT_DAYS));
    const due = emiLoans.filter((l) => daysBetween(l.disbursedOn!, date) >= EMI_MIN_GAP_DAYS);
    if (due.length > 0) {
      const loan = rng.pick(due);
      return {
        customer_id: loan.row.customer_id, application_id: loan.row.id, category: 'emi_payment', direction: 'debit',
        channel: 'system', amount_paise: loan.emiPaise!, status: txnStatus(rng, 'emi_payment', date),
        txn_at: randomTime(rng, date, CHANNEL_HOURS.system),
      };
    }
    // No loan has an EMI due yet (early in the year): fall back to a plain transfer.
    spec = CATEGORY_MIX[segment].find((s) => s.category === 'neft_transfer')!;
  }

  const date =
    spec.category === 'salary_credit'
      ? isoDate(month.year, month.month, rng.pick([1, 2, 3, month.days - 1, month.days]))
      : randomDay(rng, month);
  const pool = customers.filter((c) => c.row.onboarded_on <= date);
  const customer = rng.weighted(pool.map((c) => [c, c.activity] as const)).row;
  const channel = rng.weighted(spec.channels);

  return {
    customer_id: customer.id,
    application_id: null,
    category: spec.category,
    direction: rng.chance(spec.creditShare) ? 'credit' : 'debit',
    channel,
    amount_paise: amountPaise(rng, spec.amount, spec.step),
    status: txnStatus(rng, spec.category, date),
    txn_at: randomTime(rng, date, CHANNEL_HOURS[channel]),
  };
}

function generateTransactions(
  rng: Rng, customers: readonly CustomerGen[], applications: readonly ApplicationGen[],
): TransactionRow[] {
  const drafts: TxnDraft[] = applications
    .filter((a) => a.disbursedOn !== null)
    .map((a) => ({
      customer_id: a.row.customer_id, application_id: a.row.id, category: 'loan_disbursement', direction: 'credit',
      channel: 'system', amount_paise: a.row.approved_amount_paise!, status: 'success',
      txn_at: randomTime(rng, a.disbursedOn!, DISBURSEMENT_HOURS),
    }));

  const remaining = TOTAL_TRANSACTIONS - drafts.length;
  if (remaining <= 0) throw new Error(`Disbursements (${drafts.length}) exceed the transaction budget`);

  const bySegment = allocate(remaining, SEGMENTS.map((s) => TXN_SEGMENT_SHARE[s]));
  SEGMENTS.forEach((segment, si) => {
    const active = customers.filter((c) => c.row.segment === segment && c.row.status === 'active');
    const emiLoans = applications.filter((a) => a.segment === segment && a.emiPaise !== null);
    allocate(bySegment[si]!, withGrowth(TXN_SEASONALITY[segment])).forEach((count, monthIdx) => {
      for (let k = 0; k < count; k++) drafts.push(generateTxn(rng, segment, monthAt(monthIdx), active, emiLoans));
    });
  });

  return drafts
    .sort((a, b) => a.txn_at.localeCompare(b.txn_at))
    .map((t, i) => ({ id: i + 1, txn_ref: `TXN${t.txn_at.slice(0, 10).replaceAll('-', '')}${pad(i + 1, 6)}`, ...t }));
}

/** Pure, deterministic dataset generation: the same seed always yields identical rows. */
export function generateDataset(seed: number = DEFAULT_SEED): Dataset {
  const rng = new Rng(seed);
  const branches = generateBranches();
  const customers = generateCustomers(rng);
  const applications = generateApplications(rng, customers);
  const transactions = generateTransactions(rng, customers, applications);
  return {
    branches,
    customers: customers.map((c) => c.row),
    applications: applications.map((a) => a.row),
    transactions,
  };
}
