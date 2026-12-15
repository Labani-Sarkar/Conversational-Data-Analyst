import type { Db } from './client.js';
import { FY_END, FY_START } from './seed/calendar.js';
import { PRODUCTS, SEGMENTS, type Product } from './seed/reference.js';

export interface CheckResult {
  name: string;
  violations: number;
}

const quote = (s: string) => `'${s.replaceAll("'", "''")}'`;
const productsFor = (segment: string) =>
  (Object.keys(PRODUCTS) as Product[]).filter((p) => segment in PRODUCTS[p].segments).map(quote).join(', ');

/**
 * Cross-row business rules that CHECK constraints can't express.
 * Each query returns the number of violating rows (0 = pass).
 */
const RULES: readonly { name: string; sql: string }[] = [
  {
    name: 'Customers onboarded on/after their home branch opened',
    sql: `SELECT COUNT(*) FROM customers c JOIN branches b ON b.id = c.home_branch_id WHERE c.onboarded_on < b.opened_on`,
  },
  {
    name: 'Applications made on/after customer onboarding',
    sql: `SELECT COUNT(*) FROM applications a JOIN customers c ON c.id = a.customer_id WHERE a.applied_on < c.onboarded_on`,
  },
  {
    name: 'Transactions made on/after customer onboarding',
    sql: `SELECT COUNT(*) FROM transactions t JOIN customers c ON c.id = t.customer_id WHERE date(t.txn_at) < c.onboarded_on`,
  },
  {
    name: 'Products match customer segment',
    sql: `SELECT COUNT(*) FROM applications a JOIN customers c ON c.id = a.customer_id WHERE NOT (${SEGMENTS.map(
      (s) => `(c.segment = ${quote(s)} AND a.product IN (${productsFor(s)}))`,
    ).join(' OR ')})`,
  },
  {
    name: 'No approvals without verified KYC',
    sql: `SELECT COUNT(*) FROM applications a JOIN customers c ON c.id = a.customer_id
          WHERE a.status IN ('approved', 'disbursed') AND c.kyc_status <> 'verified'`,
  },
  {
    name: 'No FY activity for dormant/closed customers',
    sql: `SELECT (SELECT COUNT(*) FROM applications a JOIN customers c ON c.id = a.customer_id WHERE c.status <> 'active')
               + (SELECT COUNT(*) FROM transactions t JOIN customers c ON c.id = t.customer_id WHERE c.status <> 'active')`,
  },
  {
    name: 'Every disbursed loan has a matching disbursement on/after decision',
    sql: `SELECT COUNT(*) FROM applications a WHERE a.status = 'disbursed' AND NOT EXISTS (
            SELECT 1 FROM transactions t WHERE t.application_id = a.id AND t.category = 'loan_disbursement'
              AND t.amount_paise = a.approved_amount_paise AND date(t.txn_at) >= a.decided_on)`,
  },
  {
    name: 'EMIs debited only after disbursement',
    sql: `SELECT COUNT(*) FROM transactions e JOIN transactions d
            ON d.application_id = e.application_id AND d.category = 'loan_disbursement'
          WHERE e.category = 'emi_payment' AND e.txn_at <= d.txn_at`,
  },
  {
    name: `All activity within FY window (${FY_START} → ${FY_END})`,
    sql: `SELECT (SELECT COUNT(*) FROM applications
                  WHERE applied_on NOT BETWEEN '${FY_START}' AND '${FY_END}'
                     OR COALESCE(decided_on, '${FY_START}') NOT BETWEEN '${FY_START}' AND '${FY_END}')
               + (SELECT COUNT(*) FROM transactions WHERE date(txn_at) NOT BETWEEN '${FY_START}' AND '${FY_END}')`,
  },
];

export function runIntegrityChecks(db: Db): CheckResult[] {
  const scalar = (sql: string) => Number(Object.values(db.prepare(sql).get() ?? {})[0] ?? 0);
  const integrity = db.prepare('PRAGMA integrity_check').all() as { integrity_check: string }[];
  return [
    { name: 'SQLite integrity_check', violations: integrity.filter((r) => r.integrity_check !== 'ok').length },
    { name: 'Foreign keys resolve', violations: db.prepare('PRAGMA foreign_key_check').all().length },
    ...RULES.map(({ name, sql }) => ({ name, violations: scalar(sql) })),
  ];
}

export function tableCounts(db: Db): Record<string, number> {
  const tables = ['branches', 'customers', 'applications', 'transactions'] as const;
  return Object.fromEntries(
    tables.map((t) => [t, (db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n]),
  );
}
