import { afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { AnalyticsResponseSchema, ApiErrorSchema, type AnalyticsResponse, type AnsweredResponse, type QueryIntent } from '@cda/shared';
import { compileIntent } from '../src/analytics/compiler.js';
import { executeQuery } from '../src/analytics/executor.js';
import { openReadOnlyDb } from '../src/db/readonly.js';
import { createTestContext } from './helpers.js';

const ctx = createTestContext();
afterAll(ctx.cleanup);

async function ask(question: string, app = ctx.app): Promise<AnalyticsResponse> {
  const res = await request(app).post('/api/analytics/query').send({ question }).expect(200);
  return AnalyticsResponseSchema.parse(res.body);
}
async function answered(question: string): Promise<AnsweredResponse> {
  const r = await ask(question);
  if (r.status !== 'answered') throw new Error(`Expected answer for "${question}", got ${JSON.stringify(r)}`);
  return r;
}

// Independent ground truth: raw rows aggregated in JS, not the compiler's SQL.
type AppRow = { segment: string; branch: string; status: string; applied_on: string };
type TxnRow = { segment: string; status: string; category: string; amount_paise: number; txn_at: string };
const apps = ctx.db.prepare(`SELECT c.segment, b.branch_code AS branch, a.status, a.applied_on
  FROM applications a JOIN customers c ON c.id = a.customer_id JOIN branches b ON b.id = a.branch_id`).all() as AppRow[];
const txns = ctx.db.prepare(`SELECT c.segment, t.status, t.category, t.amount_paise, t.txn_at
  FROM transactions t JOIN customers c ON c.id = t.customer_id`).all() as TxnRow[];
const isApproved = (s: string) => s === 'approved' || s === 'disbursed';
const isDecided = (s: string) => isApproved(s) || s === 'rejected';
const approvalRate = (rows: AppRow[]) =>
  Math.round((10000 * rows.filter((r) => isApproved(r.status)).length) / rows.filter((r) => isDecided(r.status)).length) / 100;
const inQ3 = (d: string) => d >= '2025-10-01' && d < '2026-01-01';

describe('read-only analytics connection', () => {
  it.each([
    'DELETE FROM branches',
    "UPDATE customers SET segment = 'Retail'",
    'CREATE TABLE x (id INTEGER)',
    'PRAGMA query_only = OFF',
    "ATTACH DATABASE ':memory:' AS other",
  ])('blocks: %s', (sql) => {
    expect(() => ctx.readonlyDb.exec(sql)).toThrow();
  });

  it('still allows reads and refuses in-memory databases', () => {
    expect(ctx.readonlyDb.prepare('SELECT COUNT(*) AS n FROM branches').get()).toEqual({ n: 8 });
    expect(() => openReadOnlyDb(':memory:')).toThrow(/file-backed/);
  });
});

describe('compiler and executor', () => {
  const intent = (over: Partial<QueryIntent>): QueryIntent => ({
    metric: 'transaction_count', groupBy: [], filters: [], timeRange: null, sort: null, limit: null, ...over,
  });

  it('binds every value as a parameter, never in the SQL text', () => {
    const hostile = "MUM01') OR 1=1; DROP TABLE branches; --";
    const q = compileIntent(intent({ filters: [{ field: 'branch', values: [hostile], exclude: false }], timeRange: { from: '2025-10', to: '2025-12' } }), 100);
    expect(q.sql).not.toContain(hostile);
    expect(q.sql).not.toContain('2025-10');
    expect(q.params).toEqual([hostile, '2025-10-01', '2026-01-01', 101]);
    expect(executeQuery(ctx.readonlyDb, q).rows).toEqual([{ transaction_count: 0 }]); // matched nothing, harmed nothing
    expect(ctx.db.prepare('SELECT COUNT(*) AS n FROM branches').get()).toEqual({ n: 8 });
  });

  it('refuses to execute anything that is not a single SELECT', () => {
    const q = compileIntent(intent({}), 10);
    expect(() => executeQuery(ctx.readonlyDb, { ...q, sql: 'DELETE FROM branches' })).toThrow(/non-SELECT/);
    expect(() => executeQuery(ctx.readonlyDb, { ...q, sql: `${q.sql}; DELETE FROM branches` })).toThrow(/non-SELECT/);
  });
});

describe('metric correctness (vs. independent JS aggregation)', () => {
  it('approval rate uses decided applications as the denominator', async () => {
    const r = await answered('approval rate by segment');
    for (const row of r.rows) {
      const segmentApps = apps.filter((a) => a.segment === row.segment);
      expect(row.approval_rate).toBe(approvalRate(segmentApps));
      expect(row.decided_applications).toBe(segmentApps.filter((a) => isDecided(a.status)).length);
    }
  });

  it('rejection rate and approval rate are complementary over decided applications', async () => {
    const approval = await answered('approval rate by branch');
    const rejection = await answered('rejection rate by branch');
    for (const row of approval.rows) {
      const match = rejection.rows.find((x) => x.branch_code === row.branch_code)!;
      expect((row.approval_rate as number) + (match.rejection_rate as number)).toBeCloseTo(100, 1);
    }
  });

  it('transaction value and average exclude unsuccessful transactions and loan disbursements', async () => {
    const ok = txns.filter((t) => t.status === 'success' && t.category !== 'loan_disbursement');
    const value = await answered('total transaction value');
    expect(value.rows[0]!.transaction_value).toBe(ok.reduce((s, t) => s + t.amount_paise, 0));
    expect(value.rows[0]!.transaction_value).toBeLessThan(txns.reduce((s, t) => s + t.amount_paise, 0));
    const avg = await answered('average transaction value');
    expect(avg.rows[0]!.average_transaction_value).toBe(Math.round(ok.reduce((s, t) => s + t.amount_paise, 0) / ok.length));
    expect(avg.rows[0]!.transaction_count).toBe(ok.length);
  });

  it('includes loan disbursements only when asked for (filter or category breakdown)', async () => {
    const disbursed = txns.filter((t) => t.status === 'success' && t.category === 'loan_disbursement');
    const asked = await answered('total disbursed amount');
    expect(asked.rows[0]!.transaction_value).toBe(disbursed.reduce((s, t) => s + t.amount_paise, 0));
    const byCategory = await answered('transaction value by category');
    expect(byCategory.rows.some((r) => r.category === 'loan_disbursement')).toBe(true);
  });

  it('refuses value metrics over failed transactions instead of returning a misleading total', async () => {
    expect((await ask('value of failed transactions')).status).toBe('unsupported');
    expect((await answered('failed transactions by category')).rows.length).toBeGreaterThan(0); // counts are fine
  });
});

describe('zero denominators', () => {
  it('returns null (not 0 or an error) when nothing is decided', async () => {
    const r = await answered('approval rate for withdrawn applications');
    expect(r.rows).toEqual([{ approval_rate: null, approved_applications: 0, decided_applications: 0 }]);
    expect(r.answer).toMatch(/can't be calculated: there are no decided applications/);
  });

  it('handles all-null groups', async () => {
    const r = await answered('approval rate by segment for pending applications');
    expect(r.rows.every((row) => row.approval_rate === null)).toBe(true);
    expect(r.answer).toMatch(/every group has no decided applications/);
  });
});

describe('bounded results', () => {
  const small = createTestContext({ maxRows: 5 });
  afterAll(small.cleanup);

  it('caps rows at maxRows and reports truncation', async () => {
    const r = await ask('transaction count by month', small.app);
    expect(r).toMatchObject({ status: 'answered', meta: { rowCount: 5, truncated: true, maxRows: 5 } });
    if (r.status === 'answered') expect(r.answer).toMatch(/first 5 rows/);
  });

  it('a user top-N is not truncation', async () => {
    const r = await ask('top 3 branches by transaction value', small.app);
    expect(r).toMatchObject({ status: 'answered', meta: { rowCount: 3, truncated: false } });
  });
});

describe('graceful non-answers and errors', () => {
  it('clarification and unsupported are 200s with no query run', async () => {
    const c = await ask('how many by segment');
    expect(c).toMatchObject({ status: 'clarification', meta: { durationMs: { query: null } } });
    const u = await ask('profit by branch');
    expect(u).toMatchObject({ status: 'unsupported', message: expect.stringMatching(/Profitability/) });
  });

  it('400 on an invalid body', async () => {
    const res = await request(ctx.app).post('/api/analytics/query').send({ question: '' }).expect(400);
    expect(ApiErrorSchema.parse(res.body).error.code).toBe('VALIDATION_ERROR');
  });

  it('502 when the provider fails, without leaking internals', async () => {
    const broken = createTestContext({ provider: { name: 'broken', parse: async () => ({ kind: 'query', intent: { metric: 'x' } }) } });
    const res = await request(broken.app).post('/api/analytics/query').send({ question: 'anything' }).expect(502);
    expect(ApiErrorSchema.parse(res.body).error).toEqual({ code: 'INTENT_PROVIDER_ERROR', message: expect.any(String) });
    broken.cleanup();
  });

  it('500 QUERY_FAILED when the database is unavailable, without leaking SQL', async () => {
    const down = createTestContext();
    down.readonlyDb.close();
    const res = await request(down.app).post('/api/analytics/query').send({ question: 'approval rate by branch' }).expect(500);
    expect(res.body).toEqual({ error: { code: 'QUERY_FAILED', message: 'The analytics query could not be executed.' } });
    down.cleanup();
  });
});

describe('assignment examples, end to end through the API', () => {
  it('1. Which branch had the highest loan application volume last quarter?', async () => {
    const r = await answered('Which branch had the highest loan application volume last quarter?');
    expect(r.intent).toMatchObject({ metric: 'application_count', groupBy: ['branch'], timeRange: { from: '2025-10', to: '2025-12' }, limit: 1 });
    const counts = new Map<string, number>();
    for (const a of apps.filter((x) => inQ3(x.applied_on))) counts.set(a.branch, (counts.get(a.branch) ?? 0) + 1);
    const max = Math.max(...counts.values());
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]!.application_count).toBe(max);
    expect(counts.get(r.rows[0]!.branch_code as string)).toBe(max);
    expect(r.chart?.type).toBe('bar');
  });

  it('2. What is the approval rate for each customer segment in Q3?', async () => {
    const r = await answered('What is the approval rate for each customer segment in Q3?');
    expect(r.intent).toMatchObject({ metric: 'approval_rate', groupBy: ['segment'], timeRange: { from: '2025-10', to: '2025-12' } });
    expect(r.rows).toHaveLength(3);
    for (const row of r.rows) {
      expect(row.approval_rate).toBe(approvalRate(apps.filter((a) => a.segment === row.segment && inQ3(a.applied_on))));
    }
    expect(r.metric.definition).toMatch(/decided/);
  });

  it('3. Show monthly transaction value for Retail customers in Mumbai', async () => {
    const r = await answered('Show monthly transaction value for Retail customers in Mumbai');
    expect(r.intent.groupBy).toEqual(['month']);
    expect(r.rows.map((x) => x.month)).toEqual([...r.rows.map((x) => x.month as string)].sort());
    expect(r.chart).toMatchObject({ type: 'line', xKey: 'month', yKey: 'transaction_value', unit: 'paise' });
    expect(r.sql.preview).toContain("c.segment IN ('Retail')");
    expect(r.sql.preview).toContain("t.status = 'success'");
  });

  it('4. Top 5 customers by average transaction value since October', async () => {
    const r = await answered('Top 5 customers by average transaction value since October');
    expect(r.intent).toMatchObject({ metric: 'average_transaction_value', groupBy: ['customer'], limit: 5, timeRange: { from: '2025-10', to: '2026-03' } });
    expect(r.rows).toHaveLength(5);
    const values = r.rows.map((x) => x.average_transaction_value as number);
    expect(values).toEqual([...values].sort((a, b) => b - a));
    expect(r.meta.truncated).toBe(false);
  });
});
