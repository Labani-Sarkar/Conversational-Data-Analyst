import { afterAll, describe, expect, it } from 'vitest';
import { openDb } from '../src/db/client.js';
import { generateDataset, insertDataset } from '../src/db/seed/index.js';
import { runIntegrityChecks, tableCounts } from '../src/db/verify.js';

const db = openDb(':memory:');
insertDataset(db, generateDataset());
afterAll(() => db.close());

const all = <T>(sql: string) => db.prepare(sql).all() as T[];

describe('synthetic banking dataset', () => {
  it('is deterministic for a given seed and varies across seeds', () => {
    expect(generateDataset(7)).toEqual(generateDataset(7));
    expect(generateDataset(7)).not.toEqual(generateDataset(8));
  });

  it('has the exact target volumes', () => {
    expect(tableCounts(db)).toEqual({ branches: 8, customers: 200, applications: 600, transactions: 2000 });
  });

  it('passes every integrity check', () => {
    const failures = runIntegrityChecks(db).filter((r) => r.violations > 0);
    expect(failures).toEqual([]);
  });

  it('covers all segments and realistic statuses', () => {
    const segments = all<{ segment: string }>('SELECT DISTINCT segment FROM customers').map((r) => r.segment);
    expect(segments.sort()).toEqual(['Corporate', 'Retail', 'SME']);
    const statuses = all<{ status: string }>('SELECT DISTINCT status FROM applications').map((r) => r.status);
    expect(statuses.sort()).toEqual(['approved', 'disbursed', 'rejected', 'submitted', 'under_review', 'withdrawn']);
  });

  it('spans 12 months with clearly varying monthly volumes', () => {
    for (const sql of [
      'SELECT substr(applied_on, 1, 7) AS m, COUNT(*) AS n FROM applications GROUP BY m',
      'SELECT substr(txn_at, 1, 7) AS m, COUNT(*) AS n FROM transactions GROUP BY m',
    ]) {
      const counts = all<{ n: number }>(sql).map((r) => r.n);
      expect(counts).toHaveLength(12);
      expect(Math.max(...counts) / Math.min(...counts)).toBeGreaterThan(1.3);
    }
  });
});

describe('schema constraints', () => {
  const insertTxn = (category: string, direction: string, channel: string, amountPaise: number | string) =>
    db
      .prepare(
        `INSERT INTO transactions (txn_ref, customer_id, category, direction, channel, amount_paise, status, txn_at)
         VALUES ('T-TEST', 1, ?, ?, ?, ?, 'success', '2025-06-01 10:00:00')`,
      )
      .run(category, direction, channel, amountPaise);

  it('rejects non-integer money (STRICT paise columns)', () => {
    expect(() => insertTxn('neft_transfer', 'debit', 'net_banking', 100.5)).toThrow();
    expect(() => insertTxn('neft_transfer', 'debit', 'net_banking', 'abc')).toThrow();
  });

  it('enforces payment-rail and category rules', () => {
    expect(() => insertTxn('rtgs_transfer', 'debit', 'net_banking', 100_000_00)).toThrow(/CHECK/); // < ₹2L
    expect(() => insertTxn('salary_credit', 'debit', 'system', 50_000_00)).toThrow(/CHECK/);
    expect(() => insertTxn('cash_withdrawal', 'debit', 'upi', 5_000_00)).toThrow(/CHECK/);
  });

  it('enforces application status consistency', () => {
    const insertApp = (status: string, approved: number | null, decided: string | null) =>
      db
        .prepare(
          `INSERT INTO applications (application_ref, customer_id, branch_id, product, channel,
             requested_amount_paise, approved_amount_paise, status, applied_on, decided_on)
           VALUES ('A-TEST', 1, 1, 'personal_loan', 'branch', 100000, ?, ?, '2025-06-01', ?)`,
        )
        .run(approved, status, decided);
    expect(() => insertApp('approved', 200000, '2025-06-05')).toThrow(/CHECK/); // approved > requested
    expect(() => insertApp('rejected', null, null)).toThrow(/CHECK/); // closed without decision date
    expect(() => insertApp('under_review', null, '2025-06-05')).toThrow(/CHECK/); // open with decision date
  });

  it('only links loan transactions to the owning customer’s disbursed application', () => {
    const app = db
      .prepare(`SELECT id, customer_id FROM applications WHERE status = 'rejected' LIMIT 1`)
      .get() as { id: number; customer_id: number };
    const link = (customerId: number) =>
      db
        .prepare(
          `INSERT INTO transactions (txn_ref, customer_id, application_id, category, direction, channel, amount_paise, status, txn_at)
           VALUES ('T-EMI', ?, ?, 'emi_payment', 'debit', 'system', 100000, 'success', '2025-06-05 03:00:00')`,
        )
        .run(customerId, app.id);
    expect(() => link(app.customer_id)).toThrow(/disbursed application/);
    expect(() => link(app.customer_id === 1 ? 2 : 1)).toThrow(/does not match/);
  });
});
