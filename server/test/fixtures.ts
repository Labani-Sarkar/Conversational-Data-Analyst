import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAnalyticsService, type AnalyticsService } from '../src/analytics/index.js';
import { createApp } from '../src/app.js';
import { openDb, type Db } from '../src/db/client.js';
import { openReadOnlyDb } from '../src/db/readonly.js';
import { createIntentEngine, createProvider, loadSemanticContext, type IntentEngine, type IntentProvider } from '../src/semantic/index.js';
import { createStubAnalyst } from '../src/services/analyst.js';

/**
 * Hand-built, isolated fixtures: a fresh migrated database per suite holding only the
 * rows a test declares, so every expected number can be checked by hand.
 */

type AppStatus = 'submitted' | 'under_review' | 'approved' | 'rejected' | 'disbursed' | 'withdrawn';
type TxnStatus = 'success' | 'failed' | 'pending' | 'reversed';

const CREDIT = new Set(['salary_credit', 'cash_deposit', 'loan_disbursement', 'interest_credit']);
const CHANNEL: Record<string, string> = {
  upi_payment: 'upi', card_payment: 'card', cash_deposit: 'branch', cash_withdrawal: 'branch', loan_disbursement: 'system',
  emi_payment: 'system', interest_credit: 'system', service_charge: 'system',
};

export interface FixtureBuilder {
  branch(b: { code: string; name: string; city: string; region: 'North' | 'South' | 'East' | 'West' }): number;
  customer(c: { code: string; name: string; segment: 'Retail' | 'SME' | 'Corporate'; homeBranch: number }): number;
  /** Adds `count` identical applications; returns the id of the last one. */
  applications(a: { customer: number; branch: number; status: AppStatus; appliedOn: string; count?: number; product?: string; amountPaise?: number }): number;
  txn(t: { customer: number; category: string; amountPaise: number; at: string; status?: TxnStatus; application?: number }): void;
}

export interface FixtureContext {
  db: Db;
  engine: IntentEngine;
  analytics: AnalyticsService;
  app: ReturnType<typeof createApp>;
  cleanup(): void;
}

export function createFixtureContext(build: (f: FixtureBuilder) => void, opts: { provider?: IntentProvider } = {}): FixtureContext {
  const dir = mkdtempSync(join(tmpdir(), 'cda-fixture-'));
  const path = join(dir, 'fixture.db');
  const db = openDb(path);
  let seq = 0;
  const next = () => ++seq;

  const f: FixtureBuilder = {
    branch({ code, name, city, region }) {
      const id = next();
      db.prepare('INSERT INTO branches (id, branch_code, ifsc, name, city, state, region, opened_on) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(id, code, `CDAB0${String(id).padStart(6, '0')}`, name, city, city, region, '2010-01-01');
      return id;
    },
    customer({ code, name, segment, homeBranch }) {
      const id = next();
      db.prepare(`INSERT INTO customers (id, customer_code, full_name, segment, home_branch_id, kyc_status, risk_rating, status, onboarded_on)
                  VALUES (?, ?, ?, ?, ?, 'verified', 'low', 'active', '2020-01-01')`).run(id, code, name, segment, homeBranch);
      return id;
    },
    applications({ customer, branch, status, appliedOn, count = 1, product = 'personal_loan', amountPaise = 10_000_000 }) {
      const decided = !['submitted', 'under_review'].includes(status);
      const sanctioned = status === 'approved' || status === 'disbursed';
      let id = 0;
      for (let i = 0; i < count; i++) {
        id = next();
        db.prepare(`INSERT INTO applications (id, application_ref, customer_id, branch_id, product, channel, requested_amount_paise,
                      approved_amount_paise, status, applied_on, decided_on) VALUES (?, ?, ?, ?, ?, 'branch', ?, ?, ?, ?, ?)`)
          .run(id, `APP${id}`, customer, branch, product, amountPaise, sanctioned ? amountPaise : null, status, appliedOn, decided ? appliedOn : null);
      }
      return id;
    },
    txn({ customer, category, amountPaise, at, status = 'success', application }) {
      const id = next();
      db.prepare(`INSERT INTO transactions (id, txn_ref, customer_id, application_id, category, direction, channel, amount_paise, status, txn_at)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(id, `TXN${id}`, customer, application ?? null, category, CREDIT.has(category) ? 'credit' : 'debit',
          CHANNEL[category] ?? 'net_banking', amountPaise, status, at);
    },
  };

  db.exec('BEGIN');
  build(f);
  db.exec('COMMIT');

  const readonlyDb = openReadOnlyDb(path);
  const engine = createIntentEngine(opts.provider ?? createProvider('mock'), loadSemanticContext(db));
  const analytics = createAnalyticsService({ engine, db: readonlyDb });
  const app = createApp({ db, analyst: createStubAnalyst(db), intents: engine, analytics });
  return {
    db, engine, analytics, app,
    cleanup() {
      readonlyDb.close();
      db.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
