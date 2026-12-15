import { afterAll, describe, expect, it } from 'vitest';
import type { IntentResult, QueryIntent } from '@cda/shared';
import { openDb } from '../src/db/client.js';
import { seedIfEmpty } from '../src/db/seed/index.js';
import { createIntentEngine, createProvider, IntentProviderError, loadSemanticContext } from '../src/semantic/index.js';
import type { IntentProvider } from '../src/semantic/providers/types.js';

const db = openDb(':memory:');
seedIfEmpty(db);
const ctx = loadSemanticContext(db);
const engine = createIntentEngine(createProvider('mock'), ctx);
afterAll(() => db.close());

async function query(question: string): Promise<QueryIntent> {
  const r = await engine.parse(question);
  if (r.kind !== 'query') throw new Error(`Expected query for "${question}", got ${JSON.stringify(r)}`);
  return r.intent;
}
const kindOf = async (q: string) => (await engine.parse(q)).kind;

describe('semantic context', () => {
  it('loads branches and the data range from the database', () => {
    expect(ctx.branches).toHaveLength(8);
    expect(ctx.dataRange).toEqual({ from: '2025-04', to: '2026-03' });
  });
});

describe('paraphrases converge on the same intent', () => {
  const groups: [string, Partial<QueryIntent>, string[]][] = [
    ['approval rate by branch', { metric: 'approval_rate', groupBy: ['branch'] }, [
      'approval rate by branch',
      'What % of applications were approved in each branch?',
      'branch-wise approval ratio',
      'show me the share of approved loans per branch',
      'Approval percentage across branches',
    ]],
    ['monthly transaction count', { metric: 'transaction_count', groupBy: ['month'] }, [
      'number of transactions by month',
      'how many transactions happened each month',
      'monthly transaction volume',
      'transaction count trend',
    ]],
    ['rejections by segment', { metric: 'rejected_count', groupBy: ['segment'] }, [
      'How many loans got rejected per segment?',
      'number of declined applications by customer segment',
      'rejections for each segment',
    ]],
    ['avg transaction value by segment', { metric: 'average_transaction_value', groupBy: ['segment'] }, [
      'average transaction value by segment',
      'avg ticket size per segment',
      'mean transaction amount across segments',
    ]],
  ];

  for (const [name, expected, questions] of groups) {
    it(name, async () => {
      for (const q of questions) expect(await query(q), q).toMatchObject(expected);
    });
  }
});

describe('structured extraction', () => {
  it('filters, negation and multi-value lists', async () => {
    expect((await query('non-retail transaction value by branch')).filters).toContainEqual({ field: 'segment', values: ['Retail'], exclude: true });
    expect((await query('transactions except Mumbai and Delhi by region')).filters).toContainEqual({ field: 'branch', values: ['MUM01', 'DEL01'], exclude: true });
    expect((await query('rejection rate for SME and corporate')).filters).toContainEqual({ field: 'segment', values: ['SME', 'Corporate'], exclude: false });
    expect((await query('applications in Bombay')).filters).toContainEqual({ field: 'branch', values: ['MUM01'], exclude: false });
  });

  it('defaults transaction metrics to successful transactions', async () => {
    expect((await query('transaction value by month')).filters).toContainEqual({ field: 'transaction_status', values: ['success'], exclude: false });
    expect((await query('failed transactions by category')).filters).toEqual([{ field: 'transaction_status', values: ['failed'], exclude: false }]);
  });

  it('excludes loan disbursements from transaction metrics unless a category is requested', async () => {
    const excluded = { field: 'category', values: ['loan_disbursement'], exclude: true };
    expect((await query('average transaction value by customer')).filters).toContainEqual(excluded);
    expect((await query('transaction count by month except UPI')).filters).toContainEqual({ ...excluded, values: ['upi_payment', 'loan_disbursement'] });
    expect((await query('disbursed amount by branch')).filters).toContainEqual({ field: 'category', values: ['loan_disbursement'], exclude: false });
    expect((await query('transaction value by category')).filters.some((f) => f.field === 'category')).toBe(false);
  });

  it('sorting and limits from superlatives and top-N', async () => {
    expect(await query('Which branch had the highest application volume?')).toMatchObject({ groupBy: ['branch'], sort: { by: 'metric', direction: 'desc' }, limit: 1 });
    expect(await query('which segment has the lowest approval rate')).toMatchObject({ sort: { direction: 'asc' }, limit: 1 });
    expect(await query('which 3 branches had the highest transaction value')).toMatchObject({ limit: 3 });
    expect(await query('top five customers by transaction count')).toMatchObject({ groupBy: ['customer'], limit: 5 });
    expect(await query('rank branches by rejection rate')).toMatchObject({ sort: { direction: 'desc' }, limit: null });
    expect(await query('transaction count by customer')).toMatchObject({ limit: 10 }); // high-cardinality default
  });

  it('multiple dimensions and comparisons', async () => {
    expect((await query('transaction value by region and month')).groupBy).toEqual(['region', 'month']);
    expect((await query('compare sme and corporate transaction value')).groupBy).toEqual(['segment']);
  });

  it.each([
    ['approvals last quarter', { from: '2025-10', to: '2025-12' }],
    ['approvals this quarter', { from: '2026-01', to: '2026-03' }],
    ['approvals last month', { from: '2026-02', to: '2026-02' }],
    ['approvals in the last 6 months', { from: '2025-10', to: '2026-03' }],
    ['approvals in Q1', { from: '2025-04', to: '2025-06' }],
    ['approvals in Q3 FY26', { from: '2025-10', to: '2025-12' }],
    ['approvals in Q3 2025', { from: '2025-07', to: '2025-09' }],
    ['approvals in H2', { from: '2025-10', to: '2026-03' }],
    ['approvals in March', { from: '2026-03', to: '2026-03' }],
    ['approvals in may 2025', { from: '2025-05', to: '2025-05' }],
    ['approvals between October and December', { from: '2025-10', to: '2025-12' }],
    ['approvals since November', { from: '2025-11', to: '2026-03' }],
    ['approvals this year', { from: '2025-04', to: '2026-03' }],
    ['approvals in FY 2025-26', { from: '2025-04', to: '2026-03' }],
    ['approvals in 2025', { from: '2025-04', to: '2025-12' }], // clipped to data
  ])('time: %s', async (q, range) => {
    expect((await query(q)).timeRange).toEqual(range);
  });

  it('does not read "may" the verb as a month', async () => {
    expect((await query('approval rate by branch, may I see it?')).timeRange).toBeNull();
  });
});

describe('ambiguity → clarification', () => {
  it.each([
    'how many by segment', // applications or transactions?
    'show me rates by branch', // approval or rejection?
    'approval and rejection rate by segment', // two metrics
    'highest transaction value', // across which dimension?
    'business customers transaction count', // SME or Corporate?
    'show branches', // which metric?
    'average number of transactions per customer',
  ])('%s', async (q) => {
    const r = await engine.parse(q);
    expect(r.kind).toBe('clarification');
    if (r.kind === 'clarification') expect(r.options.length).toBeGreaterThanOrEqual(2);
  });
});

describe('unsupported requests', () => {
  it.each([
    ['profit by branch', /Profitability/],
    ['NPA ratio by segment', /NPAs/],
    ['What will next month approvals be?', /forecasts/],
    ['delete all rejected applications', /read-only/],
    ['SELECT * FROM customers', /do not run SQL/],
    ['what is the weather in delhi', /could not find/],
    ['how many customers are in each segment', /Counting customers/],
    ['approval rate by transaction category', /can't be broken down/],
    ['transaction value by product', /can't be broken down/],
    ['average loan amount by branch', /Application amounts/],
    ['transaction count in 2024', /no data/],
  ])('%s', async (q, reason) => {
    const r = await engine.parse(q);
    expect(r.kind).toBe('unsupported');
    if (r.kind === 'unsupported') expect(r.reason).toMatch(reason);
  });
});

describe('unrecognised qualifiers are rejected, never silently dropped', () => {
  it.each([
    ['approval rate for women customers', /narrow customers by "women"/],
    ['rejection rate for high risk customers', /narrow customers by "high risk"/],
    ['monthly transaction value for premium customers in Mumbai', /narrow customers by "premium"/],
    ['approval rate yesterday', /by month.*"yesterday"/],
    ['transaction count by week', /by month.*"week"/],
    ['approval rate by channel', /break approval rate down by "channel"/],
    ['approval rate by quarter', /"quarter" couldn't be used/],
    ['Top 5 customers by transaction value in Q3 and Q4', /"q4" couldn't be used/],
    ['Top 5 customers by transaction value from Q3 to Q4', /"q4" couldn't be used/],
  ])('"%s"', async (question, reason) => {
    const r = await engine.parse(question);
    expect(r.kind).toBe('unsupported');
    if (r.kind === 'unsupported') {
      expect(r.reason).toMatch(reason);
      expect(r.suggestions.length).toBeGreaterThan(0);
    }
  });

  it('suggested alternatives are themselves answerable', async () => {
    for (const q of ['approval rate for women customers', 'approval rate yesterday', 'approval rate by channel', 'approval rate by quarter']) {
      const r = await engine.parse(q);
      if (r.kind !== 'unsupported') throw new Error(q);
      for (const s of r.suggestions) expect(await kindOf(s), s).toBe('query');
    }
  });

  it.each([
    'what is the rejection rate across our different branches',
    'show me all the branches approval rates',
    'loan approval rate by branch',
    'total transaction value for each customer segment',
    'transaction value by region and month',
    'approval rate for Retail customers in Q3',
  ])('neutral wording still answers: "%s"', async (question) => {
    expect(await kindOf(question)).toBe('query');
  });
});

describe('engine validation applies to any provider', () => {
  const fake = (output: unknown): IntentProvider => ({ name: 'fake', parse: async () => output });
  const run = (output: unknown) => createIntentEngine(fake(output), ctx).parse('anything');

  it('rejects output that fails the schema (e.g. a smuggled SQL field)', async () => {
    await expect(run({ kind: 'query', intent: { metric: 'approval_rate', sql: 'DROP TABLE x' } })).rejects.toBeInstanceOf(IntentProviderError);
    await expect(run('SELECT 1')).rejects.toBeInstanceOf(IntentProviderError);
  });

  it('wraps provider failures', async () => {
    const failing: IntentProvider = { name: 'boom', parse: async () => { throw new Error('timeout'); } };
    await expect(createIntentEngine(failing, ctx).parse('q')).rejects.toBeInstanceOf(IntentProviderError);
  });

  it('turns registry violations into unsupported results', async () => {
    const r1 = await run({ kind: 'query', intent: { metric: 'approval_rate', filters: [{ field: 'category', values: ['upi_payment'] }] } });
    expect(r1.kind).toBe('unsupported');
    const r2 = await run({ kind: 'query', intent: { metric: 'transaction_count', filters: [{ field: 'branch', values: ["X' OR 1=1 --"] }] } });
    expect(r2).toMatchObject({ kind: 'unsupported', reason: expect.stringMatching(/Unknown branch/) });
  });

  it('canonicalizes values and fills defaults', async () => {
    const r = (await run({
      kind: 'query',
      intent: { metric: 'transaction_value', groupBy: ['branch', 'branch'], filters: [{ field: 'branch', values: ['bangalore'] }], sort: { by: 'segment', direction: 'asc' } },
    })) as Extract<IntentResult, { kind: 'query' }>;
    expect(r.intent.groupBy).toEqual(['branch']);
    expect(r.intent.filters).toContainEqual({ field: 'branch', values: ['BLR01'], exclude: false });
    expect(r.intent.sort).toEqual({ by: 'metric', direction: 'asc' });
  });

  it('passes clarifications and unsupported results through', async () => {
    const c = { kind: 'clarification', question: 'Which?', options: ['A', 'B'] };
    expect(await run(c)).toEqual(c);
  });
});
