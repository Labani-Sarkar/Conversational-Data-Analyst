import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AnalyticsResponse, IntentResult } from '@cda/shared';
import { createIntentEngine, IntentProviderError, type IntentProvider } from '../src/semantic/index.js';
import { createFixtureContext, type FixtureContext } from './fixtures.js';

/**
 * A small hand-built bank. Every expected number below is derived by hand from these rows.
 *
 * Applications (sourcing branch, applied_on):
 *   SME  @ DEL01, Q3 FY26: 50 approved + 10 disbursed (= 60 approved), 20 rejected,
 *        12 submitted + 8 under review (= 20 pending), 5 withdrawn            → 105 apps
 *   Retail @ MUM01, Q3: 3 submitted (nothing decided)                        → 3 apps
 *   Corporate @ BLR01, Q2 (Aug 2025): 5 approved + 1 disbursed, 4 rejected   → 10 apps
 *
 * Transactions (customer home branch in brackets):
 *   C1 Asha Rao (Retail, MUM) Oct ₹1,000.50 UPI ✓; Oct ₹999.99 UPI ✗failed; Oct ₹700 card ↺reversed;
 *                             Oct ₹300 UPI …pending; Nov ₹50,000.01 salary ✓
 *   C6 Asha Rao (Retail, MUM — same name, different customer) Oct ₹2,500.25 NEFT ✓; Mar 31 ₹0.01 bill ✓
 *   C2 (Retail, DEL) Oct ₹99,999 UPI ✓
 *   C3 (SME, MUM)    Dec ₹1,00,000 NEFT ✓; Jan ₹3,00,000 NEFT ✓
 *   C4 (Corp, BLR)   Aug ₹9,00,000 RTGS ✓; Nov ₹3,00,000 / Dec ₹2,00,000 / Feb ₹1,00,000.01 RTGS ✓;
 *                    Feb ₹9,99,999.99 RTGS ✗failed; Nov ₹50 Cr loan disbursement ✓
 *   C5 (Corp, MUM)   Oct ₹15,00,000 NEFT ✓
 */
let fx: FixtureContext;
const ids = {} as Record<'mum' | 'del' | 'blr' | 'c1' | 'c2' | 'c3' | 'c4' | 'c5' | 'c6', number>;

beforeAll(() => {
  fx = createFixtureContext((f) => {
    ids.mum = f.branch({ code: 'MUM01', name: 'Mumbai Fort', city: 'Mumbai', region: 'West' });
    ids.del = f.branch({ code: 'DEL01', name: 'Connaught Place', city: 'New Delhi', region: 'North' });
    ids.blr = f.branch({ code: 'BLR01', name: 'MG Road', city: 'Bengaluru', region: 'South' });
    ids.c1 = f.customer({ code: 'CUST001', name: 'Asha Rao', segment: 'Retail', homeBranch: ids.mum });
    ids.c2 = f.customer({ code: 'CUST002', name: 'Vikram Singh', segment: 'Retail', homeBranch: ids.del });
    ids.c3 = f.customer({ code: 'CUST003', name: 'Kaveri Traders', segment: 'SME', homeBranch: ids.mum });
    ids.c4 = f.customer({ code: 'CUST004', name: 'Tapti Steel Ltd', segment: 'Corporate', homeBranch: ids.blr });
    ids.c5 = f.customer({ code: 'CUST005', name: 'Sindhu Cements Ltd', segment: 'Corporate', homeBranch: ids.mum });
    ids.c6 = f.customer({ code: 'CUST006', name: 'Asha Rao', segment: 'Retail', homeBranch: ids.mum });

    const sme = { customer: ids.c3, branch: ids.del };
    f.applications({ ...sme, status: 'approved', appliedOn: '2025-10-15', count: 50 });
    f.applications({ ...sme, status: 'disbursed', appliedOn: '2025-10-16', count: 10 });
    f.applications({ ...sme, status: 'rejected', appliedOn: '2025-11-10', count: 20 });
    f.applications({ ...sme, status: 'submitted', appliedOn: '2025-12-05', count: 12 });
    f.applications({ ...sme, status: 'under_review', appliedOn: '2025-12-06', count: 8 });
    f.applications({ ...sme, status: 'withdrawn', appliedOn: '2025-12-20', count: 5 });
    f.applications({ customer: ids.c1, branch: ids.mum, status: 'submitted', appliedOn: '2025-11-01', count: 3 });
    const corp = { customer: ids.c4, branch: ids.blr, appliedOn: '2025-08-12' };
    f.applications({ ...corp, status: 'approved', count: 5 });
    const loan = f.applications({ ...corp, status: 'disbursed', product: 'term_loan', amountPaise: 5_000_000_000 });
    f.applications({ ...corp, status: 'rejected', count: 4 });

    f.txn({ customer: ids.c1, category: 'upi_payment', amountPaise: 100_050, at: '2025-10-05 10:00:00' });
    f.txn({ customer: ids.c1, category: 'upi_payment', amountPaise: 99_999, at: '2025-10-06 10:00:00', status: 'failed' });
    f.txn({ customer: ids.c1, category: 'card_payment', amountPaise: 70_000, at: '2025-10-07 10:00:00', status: 'reversed' });
    f.txn({ customer: ids.c1, category: 'upi_payment', amountPaise: 30_000, at: '2025-10-08 10:00:00', status: 'pending' });
    f.txn({ customer: ids.c1, category: 'salary_credit', amountPaise: 5_000_001, at: '2025-11-01 09:00:00' });
    f.txn({ customer: ids.c6, category: 'neft_transfer', amountPaise: 250_025, at: '2025-10-20 12:00:00' });
    f.txn({ customer: ids.c6, category: 'bill_payment', amountPaise: 1, at: '2026-03-31 23:59:59' });
    f.txn({ customer: ids.c2, category: 'upi_payment', amountPaise: 9_999_900, at: '2025-10-10 10:00:00' });
    f.txn({ customer: ids.c3, category: 'neft_transfer', amountPaise: 10_000_000, at: '2025-12-01 10:00:00' });
    f.txn({ customer: ids.c3, category: 'neft_transfer', amountPaise: 30_000_000, at: '2026-01-15 10:00:00' });
    f.txn({ customer: ids.c4, category: 'rtgs_transfer', amountPaise: 900_000_000, at: '2025-08-20 10:00:00' });
    f.txn({ customer: ids.c4, category: 'rtgs_transfer', amountPaise: 300_000_000, at: '2025-11-03 10:00:00' });
    f.txn({ customer: ids.c4, category: 'rtgs_transfer', amountPaise: 200_000_000, at: '2025-12-03 10:00:00' });
    f.txn({ customer: ids.c4, category: 'rtgs_transfer', amountPaise: 100_000_001, at: '2026-02-03 10:00:00' });
    f.txn({ customer: ids.c4, category: 'rtgs_transfer', amountPaise: 99_999_999, at: '2026-02-04 10:00:00', status: 'failed' });
    f.txn({ customer: ids.c4, category: 'loan_disbursement', amountPaise: 5_000_000_000, at: '2025-11-20 10:00:00', application: loan });
    f.txn({ customer: ids.c5, category: 'neft_transfer', amountPaise: 150_000_000, at: '2025-10-25 10:00:00' });
  });
});
afterAll(() => fx.cleanup());

async function ask(question: string): Promise<AnalyticsResponse> {
  const res = await request(fx.app).post('/api/analytics/query').send({ question });
  expect(res.status).toBe(200);
  return res.body as AnalyticsResponse;
}
async function answered(question: string) {
  const body = await ask(question);
  if (body.status !== 'answered') throw new Error(`Expected an answer for "${question}", got ${body.status}: ${'message' in body ? body.message : ''}`);
  return body;
}
const rowsOf = (body: AnalyticsResponse) => (body.status === 'answered' ? body.rows : []);

describe('fixture sanity', () => {
  it('data window is derived from the fixture rows', () => {
    expect(fx.engine.context.dataRange).toEqual({ from: '2025-08', to: '2026-03' });
  });
});

describe('the four assignment questions (exact, hand-computed results)', () => {
  it('1. Which branch had the highest loan application volume last quarter?', async () => {
    const body = await answered('Which branch had the highest loan application volume last quarter?');
    expect(body.intent).toMatchObject({ metric: 'application_count', groupBy: ['branch'], timeRange: { from: '2025-10', to: '2025-12' }, limit: 1 });
    expect(body.rows).toEqual([{ branch: 'Connaught Place', branch_code: 'DEL01', application_count: 105 }]);
    expect(body.answer).toContain('105');
  });

  it('2. What is the approval rate for each customer segment in Q3?', async () => {
    const body = await answered('What is the approval rate for each customer segment in Q3?');
    expect(body.intent).toMatchObject({ metric: 'approval_rate', groupBy: ['segment'], timeRange: { from: '2025-10', to: '2025-12' } });
    // SME: 60 approved of 80 decided; Retail has nothing decided; Corporate had no Q3 applications.
    expect(body.rows).toEqual([
      { segment: 'SME', approval_rate: 75, approved_applications: 60, decided_applications: 80 },
      { segment: 'Retail', approval_rate: null, approved_applications: 0, decided_applications: 0 },
    ]);
  });

  it('3. Show monthly transaction value for Retail customers in Mumbai', async () => {
    const body = await answered('Show monthly transaction value for Retail customers in Mumbai');
    expect(body.intent).toMatchObject({ metric: 'transaction_value', groupBy: ['month'] });
    // Only successful transactions of C1 and C6 (Retail, home branch Mumbai); C2 is Retail in Delhi.
    expect(body.rows).toEqual([
      { month: '2025-10', transaction_value: 350_075, transaction_count: 2 },
      { month: '2025-11', transaction_value: 5_000_001, transaction_count: 1 },
      { month: '2026-03', transaction_value: 1, transaction_count: 1 },
    ]);
    expect(body.chart).toMatchObject({ type: 'line', xKey: 'month' });
  });

  it('4. Top 5 customers by average transaction value since October', async () => {
    const body = await answered('Top 5 customers by average transaction value since October');
    expect(body.intent).toMatchObject({ metric: 'average_transaction_value', groupBy: ['customer'], timeRange: { from: '2025-10', to: '2026-03' }, limit: 5 });
    expect(body.rows.map((r) => [r.customer_code, r.average_transaction_value, r.transaction_count])).toEqual([
      ['CUST004', 200_000_000, 3], // (3,00,000 + 2,00,000 + 1,00,000.01) / 3; Aug, failed and the disbursement excluded
      ['CUST005', 150_000_000, 1],
      ['CUST003', 20_000_000, 2],
      ['CUST002', 9_999_900, 1],
      ['CUST001', 2_550_026, 2], // (1,000.50 + 50,000.01) / 2 = 25,500.255 → rounded to the nearest paisa
    ]);
    expect(body.meta.truncated).toBe(false);
  });
});

describe('paraphrases resolve to the same answer', () => {
  const cases: [string, string[]][] = [
    ['Which branch had the highest loan application volume last quarter?', [
      'Which branch received the most loan applications in the last quarter?',
      'branch with the highest number of applications last quarter',
      'Top branch by application volume for the previous quarter',
    ]],
    ['What is the approval rate for each customer segment in Q3?', [
      'Approval rate by customer segment for Q3',
      'For Q3, how did approval rates compare across segments?',
      'segment-wise approval rate in quarter 3',
    ]],
    ['Show monthly transaction value for Retail customers in Mumbai', [
      'Monthly transaction value for retail customers in Bombay',
      'How much did Retail customers in Mumbai transact each month?',
      'Retail Mumbai transaction value trend by month',
    ]],
    ['Top 5 customers by average transaction value since October', [
      'Top 5 customers by average transaction size since October',
      'Which 5 customers have the highest average transaction value from October onwards?',
      'five customers with the largest mean transaction amount since Oct',
    ]],
  ];
  for (const [canonical, paraphrases] of cases) {
    for (const p of paraphrases) {
      it(`"${p}"`, async () => {
        const [a, b] = await Promise.all([answered(canonical), answered(p)]);
        expect(b.intent).toEqual(a.intent);
        expect(b.rows).toEqual(a.rows);
      });
    }
  }
});

describe('aggregation correctness', () => {
  it('60 approved, 20 rejected and 20 pending is a 25% rejection rate (pending and withdrawn excluded)', async () => {
    const body = await answered('rejection rate for SME customers in Q3');
    expect(body.rows).toEqual([{ rejection_rate: 25, rejected_applications: 20, decided_applications: 80 }]);
    expect(body.answer).toContain('25.0% (20 of 80 decided applications)');
    const approval = await answered('approval rate for SME customers in Q3');
    expect(approval.rows[0]).toMatchObject({ approval_rate: 75, approved_applications: 60 });
  });

  it('counts disbursed applications as approved', async () => {
    const body = await answered('approved applications for SME customers');
    expect(body.rows).toEqual([{ approved_count: 60 }]);
  });

  it('weights an overall rate by decided applications, not by averaging group rates', async () => {
    // SME 20/80 and Corporate 4/10: overall 24/90 = 26.67%, not (25 + 40) / 2.
    const overall = await answered('overall rejection rate');
    expect(overall.rows).toEqual([{ rejection_rate: 26.67, rejected_applications: 24, decided_applications: 90 }]);
    const bySegment = await answered('rejection rate by segment');
    expect(bySegment.rows).toEqual([
      { segment: 'Corporate', rejection_rate: 40, rejected_applications: 4, decided_applications: 10 },
      { segment: 'SME', rejection_rate: 25, rejected_applications: 20, decided_applications: 80 },
      { segment: 'Retail', rejection_rate: null, rejected_applications: 0, decided_applications: 0 },
    ]);
  });
});

describe('zero denominators', () => {
  it('a rate with nothing decided is null with an explanation, not 0% or an error', async () => {
    const body = await answered('rejection rate for Retail customers in Q3');
    expect(body.rows).toEqual([{ rejection_rate: null, rejected_applications: 0, decided_applications: 0 }]);
    expect(body.answer).toMatch(/can't be calculated/);
  });

  it('null rates sort last in both directions, so they never win a ranking', async () => {
    const lowest = await answered('Which segment has the lowest rejection rate?');
    expect(lowest.rows).toEqual([expect.objectContaining({ segment: 'SME', rejection_rate: 25 })]);
    const highest = await answered('Which segment has the highest rejection rate?');
    expect(highest.rows).toEqual([expect.objectContaining({ segment: 'Corporate', rejection_rate: 40 })]);
  });
});

describe('failed, reversed and pending transactions', () => {
  it('are excluded from counts, values and averages by default', async () => {
    expect(rowsOf(await answered('total transaction count'))).toEqual([{ transaction_count: 12 }]);
    const value = await answered('total transaction value');
    // C1 51,000.51 + C6 2,500.26 + C2 99,999 + C3 4,00,000 + C4 15,00,00,000.01 + C5 15,00,000 = ₹17,05,34,997.78
    expect(value.rows).toEqual([{ transaction_value: 1_705_349_978, transaction_count: 12 }]);
  });

  it('can be counted when asked for explicitly', async () => {
    expect(rowsOf(await answered('how many failed transactions'))).toEqual([{ transaction_count: 2 }]);
  });

  it('value metrics over failed transactions are refused rather than reported', async () => {
    const body = await ask('total value of failed transactions');
    expect(body.status).toBe('unsupported');
  });
});

describe('ranking', () => {
  it('ascending top-N returns the smallest values in order', async () => {
    const body = await answered('bottom 2 customers by average transaction value');
    expect(body.rows.map((r) => [r.customer_code, r.average_transaction_value])).toEqual([
      ['CUST006', 125_013], // (2,500.25 + 0.01) / 2 = 1,250.13
      ['CUST001', 2_550_026],
    ]);
  });

  it('ties are broken deterministically by the dimension key', async () => {
    // C1 and C6 both have 2 successful transactions; the tie-break is customer_code ascending.
    const body = await answered('transaction count by customer');
    const twos = body.rows.filter((r) => r.transaction_count === 2).map((r) => r.customer_code);
    expect(twos).toEqual(['CUST001', 'CUST003', 'CUST006']);
  });
});

describe('monetary precision', () => {
  it('sums stay exact to the paisa (integer paise end to end)', async () => {
    const body = await answered('total transaction value for Retail customers in Mumbai');
    expect(body.rows).toEqual([{ transaction_value: 5_350_077, transaction_count: 4 }]);
    expect(body.answer).toContain('₹53,500.77');
  });

  it('a one-paisa transaction is preserved, not rounded away', async () => {
    const body = await answered('transaction value for Retail customers in Mumbai in March 2026');
    expect(body.rows).toEqual([{ transaction_value: 1, transaction_count: 1 }]);
  });

  it('averages round half away from zero to whole paise and are integers', async () => {
    const body = await answered('average transaction value by customer');
    for (const r of body.rows) expect(Number.isInteger(r.average_transaction_value)).toBe(true);
  });

  it('loan disbursements are reported only when asked for', async () => {
    expect(rowsOf(await answered('total disbursed amount'))).toEqual([{ transaction_value: 5_000_000_000, transaction_count: 1 }]);
  });
});

describe('joins do not duplicate or drop rows', () => {
  it('application counts by branch use the sourcing branch and sum to the total', async () => {
    const total = await answered('total application volume');
    expect(total.rows).toEqual([{ application_count: 118 }]);
    const byBranch = await answered('application volume by branch');
    expect(byBranch.rows).toEqual([
      { branch: 'Connaught Place', branch_code: 'DEL01', application_count: 105 }, // SME customer's home branch is Mumbai
      { branch: 'MG Road', branch_code: 'BLR01', application_count: 10 },
      { branch: 'Mumbai Fort', branch_code: 'MUM01', application_count: 3 },
    ]);
  });

  it('transaction values by branch use the home branch and sum to the total', async () => {
    const byBranch = await answered('transaction value by branch');
    expect(byBranch.rows).toEqual([
      { branch: 'MG Road', branch_code: 'BLR01', transaction_value: 1_500_000_001, transaction_count: 4 },
      { branch: 'Mumbai Fort', branch_code: 'MUM01', transaction_value: 195_350_077, transaction_count: 7 },
      { branch: 'Connaught Place', branch_code: 'DEL01', transaction_value: 9_999_900, transaction_count: 1 },
    ]);
    const total = await answered('total transaction value');
    expect(total.rows[0]?.transaction_value).toBe(1_500_000_001 + 195_350_077 + 9_999_900);
  });

  it('customers with the same name stay separate (grouped by id, not name)', async () => {
    const body = await answered('average transaction value by customer');
    const ashas = body.rows.filter((r) => r.customer === 'Asha Rao').map((r) => r.customer_code).sort();
    expect(ashas).toEqual(['CUST001', 'CUST006']);
  });
});

describe('ambiguous and unsupported requests', () => {
  it.each([
    ['how many in Mumbai last quarter', ['Application volume', 'Transaction count']],
    ['show me the rate by segment', ['Approval rate by segment', 'Rejection rate by segment']],
  ])('"%s" asks for clarification', async (question, options) => {
    const body = await ask(question);
    expect(body).toMatchObject({ status: 'clarification', options });
  });

  it.each(['What is the account balance of CUST001?', 'delete all rejected applications', 'SELECT * FROM customers', 'weather in Delhi'])(
    '"%s" is unsupported and runs no query', async (question) => {
      const body = await ask(question);
      expect(body.status).toBe('unsupported');
    },
  );
});

describe('invalid intents from a provider', () => {
  const engineReturning = (raw: unknown) => {
    const provider: IntentProvider = { name: 'fake', parse: async () => raw };
    return createIntentEngine(provider, fx.engine.context);
  };
  const query = (intent: Record<string, unknown>) => ({ kind: 'query', intent: { metric: 'application_count', ...intent }, assumptions: [] });

  it.each([
    ['unknown metric', query({ metric: 'profit' })],
    ['raw SQL in a field', query({ metric: 'SUM(amount_paise)' })],
    ['extra field', { ...query({}), sql: 'SELECT 1' }],
    ['three dimensions', query({ groupBy: ['branch', 'segment', 'month'] })],
    ['limit out of range', query({ limit: 0 })],
    ['malformed month', query({ timeRange: { from: '2025-13', to: '2026-01' } })],
    ['reversed range', query({ timeRange: { from: '2026-01', to: '2025-10' } })],
    ['empty filter values', query({ filters: [{ field: 'segment', values: [] }] })],
    ['unknown kind', { kind: 'answer', text: '42' }],
    ['clarification with one option', { kind: 'clarification', question: 'Which?', options: ['only'] }],
  ])('rejects %s', async (_label, raw) => {
    await expect(engineReturning(raw).parse('q')).rejects.toBeInstanceOf(IntentProviderError);
  });

  it.each([
    ['a dimension the metric does not have', query({ metric: 'transaction_count', groupBy: ['product'] })],
    ['a filter value outside the catalog', query({ filters: [{ field: 'branch', values: ['Atlantis'] }] })],
    ['a filter that does not apply to the entity', query({ filters: [{ field: 'category', values: ['upi_payment'] }] })],
    ['a value metric over failed transactions', query({ metric: 'transaction_value', filters: [{ field: 'transaction_status', values: ['failed'] }] })],
  ])('turns %s into an unsupported result', async (_label, raw) => {
    const result: IntentResult = await engineReturning(raw).parse('q');
    expect(result.kind).toBe('unsupported');
  });

  it('a time range outside the data is unsupported, not an empty answer', async () => {
    const result = await engineReturning(query({ timeRange: { from: '2024-01', to: '2024-03' } })).parse('q');
    expect(result.kind).toBe('unsupported');
  });
});
