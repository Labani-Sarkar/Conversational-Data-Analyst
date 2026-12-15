import type { DatabaseSync } from 'node:sqlite';

/**
 * Ordered, append-only migrations. Never edit a shipped entry; add a new one.
 *
 * Conventions:
 * - Money is INTEGER paise (₹1 = 100 paise). STRICT tables reject non-integer values.
 * - Dates are ISO `YYYY-MM-DD`; timestamps are `YYYY-MM-DD HH:MM:SS` in IST (UTC+05:30).
 */
const MIGRATIONS: readonly string[] = [
  `
  CREATE TABLE branches (
    id           INTEGER PRIMARY KEY,
    branch_code  TEXT    NOT NULL UNIQUE CHECK (length(branch_code) = 5),
    ifsc         TEXT    NOT NULL UNIQUE
                         CHECK (ifsc GLOB '[A-Z][A-Z][A-Z][A-Z]0[0-9][0-9][0-9][0-9][0-9][0-9]'),
    name         TEXT    NOT NULL,
    city         TEXT    NOT NULL,
    state        TEXT    NOT NULL,
    region       TEXT    NOT NULL CHECK (region IN ('North', 'South', 'East', 'West')),
    opened_on    TEXT    NOT NULL CHECK (opened_on = date(opened_on))
  ) STRICT;

  CREATE TABLE customers (
    id             INTEGER PRIMARY KEY,
    customer_code  TEXT    NOT NULL UNIQUE,
    full_name      TEXT    NOT NULL CHECK (length(trim(full_name)) > 0),
    segment        TEXT    NOT NULL CHECK (segment IN ('Retail', 'SME', 'Corporate')),
    home_branch_id INTEGER NOT NULL REFERENCES branches(id),
    kyc_status     TEXT    NOT NULL CHECK (kyc_status IN ('verified', 'pending', 'expired')),
    risk_rating    TEXT    NOT NULL CHECK (risk_rating IN ('low', 'medium', 'high')),
    status         TEXT    NOT NULL CHECK (status IN ('active', 'dormant', 'closed')),
    onboarded_on   TEXT    NOT NULL CHECK (onboarded_on = date(onboarded_on))
  ) STRICT;

  CREATE TABLE applications (
    id                     INTEGER PRIMARY KEY,
    application_ref        TEXT    NOT NULL UNIQUE,
    customer_id            INTEGER NOT NULL REFERENCES customers(id),
    branch_id              INTEGER NOT NULL REFERENCES branches(id),   -- sourcing branch
    product                TEXT    NOT NULL CHECK (product IN (
                             'home_loan', 'personal_loan', 'auto_loan', 'gold_loan', 'credit_card',
                             'business_loan', 'working_capital', 'term_loan', 'overdraft')),
    channel                TEXT    NOT NULL CHECK (channel IN (
                             'branch', 'online', 'mobile', 'dsa', 'relationship_manager')),
    requested_amount_paise INTEGER NOT NULL CHECK (requested_amount_paise > 0),
    approved_amount_paise  INTEGER CHECK (approved_amount_paise > 0
                                          AND approved_amount_paise <= requested_amount_paise),
    status                 TEXT    NOT NULL CHECK (status IN (
                             'submitted', 'under_review', 'approved', 'rejected', 'disbursed', 'withdrawn')),
    applied_on             TEXT    NOT NULL CHECK (applied_on = date(applied_on)),
    decided_on             TEXT    CHECK (decided_on = date(decided_on) AND decided_on >= applied_on),

    -- Open applications have no decision date; closed ones must.
    CHECK ((status IN ('submitted', 'under_review')) = (decided_on IS NULL)),
    -- Only approved/disbursed applications carry a sanctioned amount.
    CHECK ((status IN ('approved', 'disbursed')) = (approved_amount_paise IS NOT NULL)),
    -- Cards are issued (approved), never disbursed.
    CHECK (product <> 'credit_card' OR status <> 'disbursed')
  ) STRICT;

  CREATE TABLE transactions (
    id             INTEGER PRIMARY KEY,
    txn_ref        TEXT    NOT NULL UNIQUE,
    customer_id    INTEGER NOT NULL REFERENCES customers(id),
    application_id INTEGER REFERENCES applications(id),  -- set only for loan disbursements and EMIs
    category       TEXT    NOT NULL CHECK (category IN (
                     'salary_credit', 'cash_deposit', 'cash_withdrawal', 'upi_payment', 'card_payment',
                     'bill_payment', 'neft_transfer', 'rtgs_transfer', 'imps_transfer',
                     'loan_disbursement', 'emi_payment', 'interest_credit', 'service_charge')),
    direction      TEXT    NOT NULL CHECK (direction IN ('credit', 'debit')),
    channel        TEXT    NOT NULL CHECK (channel IN (
                     'branch', 'atm', 'upi', 'card', 'net_banking', 'mobile_banking', 'system')),
    amount_paise   INTEGER NOT NULL CHECK (amount_paise > 0),
    status         TEXT    NOT NULL CHECK (status IN ('success', 'failed', 'pending', 'reversed')),
    txn_at         TEXT    NOT NULL CHECK (txn_at = datetime(txn_at)),

    CHECK (category NOT IN ('salary_credit', 'cash_deposit', 'loan_disbursement', 'interest_credit')
           OR direction = 'credit'),
    CHECK (category NOT IN ('cash_withdrawal', 'card_payment', 'bill_payment', 'emi_payment', 'service_charge')
           OR direction = 'debit'),
    CHECK ((category IN ('loan_disbursement', 'emi_payment')) = (application_id IS NOT NULL)),
    CHECK (category NOT IN ('cash_withdrawal', 'cash_deposit') OR channel IN ('branch', 'atm')),
    CHECK (category <> 'upi_payment'   OR channel = 'upi'),
    CHECK (category <> 'card_payment'  OR channel = 'card'),
    CHECK (category <> 'rtgs_transfer' OR amount_paise >= 20000000),  -- RTGS minimum ₹2,00,000
    CHECK (category <> 'imps_transfer' OR amount_paise <= 50000000),  -- IMPS limit ₹5,00,000
    CHECK (category <> 'upi_payment'   OR amount_paise <= 10000000)   -- UPI limit ₹1,00,000
  ) STRICT;

  -- Foreign keys and common analytical filters
  CREATE INDEX idx_customers_branch            ON customers(home_branch_id);
  CREATE INDEX idx_customers_segment           ON customers(segment);
  CREATE INDEX idx_applications_customer       ON applications(customer_id);
  CREATE INDEX idx_applications_branch         ON applications(branch_id);
  CREATE INDEX idx_applications_applied_on     ON applications(applied_on);
  CREATE INDEX idx_applications_status_product ON applications(status, product);
  CREATE INDEX idx_transactions_customer_at    ON transactions(customer_id, txn_at);
  CREATE INDEX idx_transactions_txn_at         ON transactions(txn_at);
  CREATE INDEX idx_transactions_category       ON transactions(category, direction);
  CREATE INDEX idx_transactions_application    ON transactions(application_id)
    WHERE application_id IS NOT NULL;
  -- At most one disbursement per application
  CREATE UNIQUE INDEX uq_transactions_disbursement ON transactions(application_id)
    WHERE category = 'loan_disbursement';

  -- Loan transactions must belong to the application's customer, and the loan must be disbursed.
  CREATE TRIGGER trg_transactions_loan_link_insert
  BEFORE INSERT ON transactions WHEN NEW.application_id IS NOT NULL
  BEGIN
    SELECT RAISE(ABORT, 'loan transaction customer does not match application customer')
    WHERE (SELECT customer_id FROM applications WHERE id = NEW.application_id) IS NOT NEW.customer_id;
    SELECT RAISE(ABORT, 'loan transaction requires a disbursed application')
    WHERE (SELECT status FROM applications WHERE id = NEW.application_id) IS NOT 'disbursed';
  END;

  CREATE TRIGGER trg_transactions_loan_link_update
  BEFORE UPDATE OF application_id, customer_id ON transactions WHEN NEW.application_id IS NOT NULL
  BEGIN
    SELECT RAISE(ABORT, 'loan transaction customer does not match application customer')
    WHERE (SELECT customer_id FROM applications WHERE id = NEW.application_id) IS NOT NEW.customer_id;
    SELECT RAISE(ABORT, 'loan transaction requires a disbursed application')
    WHERE (SELECT status FROM applications WHERE id = NEW.application_id) IS NOT 'disbursed';
  END;
  `,
];

export function migrate(db: DatabaseSync): void {
  const row = db.prepare('PRAGMA user_version').get() as { user_version: number };
  for (let v = row.user_version; v < MIGRATIONS.length; v++) {
    db.exec('BEGIN');
    try {
      db.exec(MIGRATIONS[v]!);
      db.exec(`PRAGMA user_version = ${v + 1}`);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
}
