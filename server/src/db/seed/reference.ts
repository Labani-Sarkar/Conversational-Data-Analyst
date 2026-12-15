/**
 * Reference data and business parameters for the synthetic dataset.
 * All money values here are in RUPEES for readability; the generator converts to paise.
 * Month-indexed arrays run April (0) → March (11) of FY 2025-26.
 */

export const SEGMENTS = ['Retail', 'SME', 'Corporate'] as const;
export type Segment = (typeof SEGMENTS)[number];
export type Region = 'North' | 'South' | 'East' | 'West';
export type KycStatus = 'verified' | 'pending' | 'expired';
export type RiskRating = 'low' | 'medium' | 'high';
export type CustomerStatus = 'active' | 'dormant' | 'closed';
export type Product =
  | 'home_loan'
  | 'personal_loan'
  | 'auto_loan'
  | 'gold_loan'
  | 'credit_card'
  | 'business_loan'
  | 'working_capital'
  | 'term_loan'
  | 'overdraft';
export type ApplicationChannel = 'branch' | 'online' | 'mobile' | 'dsa' | 'relationship_manager';
export type ApplicationStatus = 'submitted' | 'under_review' | 'approved' | 'rejected' | 'disbursed' | 'withdrawn';
export type TxnCategory =
  | 'salary_credit'
  | 'cash_deposit'
  | 'cash_withdrawal'
  | 'upi_payment'
  | 'card_payment'
  | 'bill_payment'
  | 'neft_transfer'
  | 'rtgs_transfer'
  | 'imps_transfer'
  | 'loan_disbursement'
  | 'emi_payment'
  | 'interest_credit'
  | 'service_charge';
export type TxnChannel = 'branch' | 'atm' | 'upi' | 'card' | 'net_banking' | 'mobile_banking' | 'system';
export type TxnStatus = 'success' | 'failed' | 'pending' | 'reversed';
export type Direction = 'credit' | 'debit';

type Weighted<T> = readonly (readonly [T, number])[];
type Range = readonly [number, number];

// ---------------------------------------------------------------- volumes

export const CUSTOMERS_BY_SEGMENT: Record<Segment, number> = { Retail: 140, SME: 45, Corporate: 15 };
export const APPLICATIONS_BY_SEGMENT: Record<Segment, number> = { Retail: 420, SME: 132, Corporate: 48 };
export const TOTAL_TRANSACTIONS = 2000;
/** Share of non-disbursement transactions per segment. */
export const TXN_SEGMENT_SHARE: Record<Segment, number> = { Retail: 0.72, SME: 0.2, Corporate: 0.08 };

// ---------------------------------------------------------------- branches (fictional bank code "CDAB")

export interface BranchSpec {
  code: string;
  ifsc: string;
  name: string;
  city: string;
  state: string;
  region: Region;
  openedOn: string;
  weight: number; // share of customers homed here
  metro: boolean; // corporate banking hub
}

export const BRANCHES: readonly BranchSpec[] = [
  { code: 'MUM01', ifsc: 'CDAB0000101', name: 'Mumbai Fort', city: 'Mumbai', state: 'Maharashtra', region: 'West', openedOn: '1998-06-15', weight: 0.2, metro: true },
  { code: 'DEL01', ifsc: 'CDAB0000201', name: 'New Delhi Connaught Place', city: 'New Delhi', state: 'Delhi', region: 'North', openedOn: '2001-03-10', weight: 0.17, metro: true },
  { code: 'BLR01', ifsc: 'CDAB0000301', name: 'Bengaluru MG Road', city: 'Bengaluru', state: 'Karnataka', region: 'South', openedOn: '2004-08-02', weight: 0.15, metro: true },
  { code: 'CHN01', ifsc: 'CDAB0000401', name: 'Chennai T Nagar', city: 'Chennai', state: 'Tamil Nadu', region: 'South', openedOn: '2006-01-20', weight: 0.1, metro: true },
  { code: 'HYD01', ifsc: 'CDAB0000501', name: 'Hyderabad Banjara Hills', city: 'Hyderabad', state: 'Telangana', region: 'South', openedOn: '2009-11-05', weight: 0.11, metro: true },
  { code: 'KOL01', ifsc: 'CDAB0000601', name: 'Kolkata Park Street', city: 'Kolkata', state: 'West Bengal', region: 'East', openedOn: '2007-04-12', weight: 0.1, metro: false },
  { code: 'AHD01', ifsc: 'CDAB0000701', name: 'Ahmedabad CG Road', city: 'Ahmedabad', state: 'Gujarat', region: 'West', openedOn: '2012-07-23', weight: 0.09, metro: false },
  { code: 'JAI01', ifsc: 'CDAB0000801', name: 'Jaipur MI Road', city: 'Jaipur', state: 'Rajasthan', region: 'North', openedOn: '2015-02-16', weight: 0.08, metro: false },
];

// ---------------------------------------------------------------- customers

export const FIRST_NAMES = [
  'Aarav', 'Vivaan', 'Aditya', 'Arjun', 'Rohan', 'Karan', 'Rahul', 'Vikram', 'Siddharth', 'Nikhil',
  'Amit', 'Suresh', 'Rajesh', 'Manoj', 'Pradeep', 'Ananya', 'Priya', 'Kavya', 'Ishita', 'Sneha',
  'Pooja', 'Neha', 'Divya', 'Meera', 'Lakshmi', 'Deepa', 'Anjali', 'Shreya', 'Riya', 'Sunita',
  'Farhan', 'Imran', 'Ayesha', 'Harpreet', 'Gurpreet', 'Joseph', 'Mary', 'Arun', 'Lavanya', 'Sourav',
] as const;
export const LAST_NAMES = [
  'Sharma', 'Verma', 'Gupta', 'Patel', 'Shah', 'Mehta', 'Iyer', 'Nair', 'Menon', 'Reddy',
  'Rao', 'Naidu', 'Pillai', 'Kumar', 'Singh', 'Das', 'Banerjee', 'Chatterjee', 'Mukherjee', 'Joshi',
  'Kulkarni', 'Deshpande', 'Agarwal', 'Jain', 'Khan', 'Fernandes', 'Thomas', 'Gill', 'Bose', 'Saxena',
] as const;
export const SME_NAME_PREFIXES = [
  'Shree Ganesh', 'Om Sai', 'Balaji', 'Shubh', 'Navkar', 'Sagar', 'Annapurna', 'Saraswati', 'Vinayak',
  'Mahalaxmi', 'Sri Venkateswara', 'Jai Ambe', 'Sunrise', 'Green Valley', 'Royal', 'Krishna',
] as const;
export const SME_NAME_KINDS = [
  'Traders', 'Enterprises', 'Textiles', 'Foods', 'Logistics', 'Agro Products', 'Engineering Works',
  'Pharma Distributors', 'Auto Components', 'Electricals', 'Packaging', 'Steel Fabricators',
] as const;
export const SME_SUFFIXES = ['Pvt Ltd', 'Pvt Ltd', 'LLP'] as const;
export const CORPORATE_NAME_PREFIXES = [
  'Sahyadri', 'Vindhya', 'Shivalik', 'Konark', 'Aravalli', 'Nilgiri', 'Satpura', 'Kalinga', 'Sindhu', 'Tapti',
] as const;
export const CORPORATE_NAME_KINDS = [
  'Infrastructure', 'Power', 'Chemicals', 'Steel', 'Cements', 'Pharmaceuticals', 'Motors', 'Energy', 'Polymers',
] as const;

/** Earliest onboarding date for customers who joined before the FY window. */
export const EARLIEST_ONBOARDING = '2010-01-01';
/** Share of Retail/SME customers onboarded during the FY (corporates are all long-standing). */
export const NEW_CUSTOMER_SHARE = 0.15;
export const KYC_VERIFIED_RATE = 0.92;
export const CUSTOMER_STATUS_MIX: Weighted<CustomerStatus> = [['active', 0.88], ['dormant', 0.09], ['closed', 0.03]];
export const RISK_MIX: Record<Segment, Weighted<RiskRating>> = {
  Retail: [['low', 0.45], ['medium', 0.4], ['high', 0.15]],
  SME: [['low', 0.35], ['medium', 0.45], ['high', 0.2]],
  Corporate: [['low', 0.6], ['medium', 0.35], ['high', 0.05]],
};

// ---------------------------------------------------------------- products & applications

export interface ProductSpec {
  /** Amount range (₹) and decision turnaround (days) per eligible segment. */
  segments: Partial<Record<Segment, { amount: Range; tatDays: Range }>>;
  baseApproval: number;
  /** Disbursed as a lump sum (false for cards: they are issued, not disbursed). */
  disburses: boolean;
  /** EMI terms; null for bullet/revolving facilities (gold loan, WC, OD). */
  emi: { annualRatePct: number; tenureMonths: number } | null;
}

export const PRODUCTS: Record<Product, ProductSpec> = {
  home_loan: { segments: { Retail: { amount: [1_500_000, 12_000_000], tatDays: [5, 15] } }, baseApproval: 0.72, disburses: true, emi: { annualRatePct: 8.5, tenureMonths: 240 } },
  personal_loan: { segments: { Retail: { amount: [50_000, 1_500_000], tatDays: [1, 5] } }, baseApproval: 0.58, disburses: true, emi: { annualRatePct: 12.5, tenureMonths: 36 } },
  auto_loan: { segments: { Retail: { amount: [300_000, 2_500_000], tatDays: [2, 7] } }, baseApproval: 0.74, disburses: true, emi: { annualRatePct: 9.25, tenureMonths: 60 } },
  gold_loan: { segments: { Retail: { amount: [25_000, 500_000], tatDays: [0, 1] } }, baseApproval: 0.93, disburses: true, emi: null },
  credit_card: { segments: { Retail: { amount: [50_000, 500_000], tatDays: [3, 10] } }, baseApproval: 0.55, disburses: false, emi: null },
  business_loan: { segments: { SME: { amount: [500_000, 20_000_000], tatDays: [7, 21] } }, baseApproval: 0.6, disburses: true, emi: { annualRatePct: 13, tenureMonths: 60 } },
  working_capital: {
    segments: { SME: { amount: [1_000_000, 50_000_000], tatDays: [10, 25] }, Corporate: { amount: [50_000_000, 1_000_000_000], tatDays: [15, 40] } },
    baseApproval: 0.68, disburses: true, emi: null,
  },
  term_loan: { segments: { Corporate: { amount: [100_000_000, 2_500_000_000], tatDays: [20, 45] } }, baseApproval: 0.7, disburses: true, emi: { annualRatePct: 9.5, tenureMonths: 84 } },
  overdraft: {
    segments: { SME: { amount: [500_000, 10_000_000], tatDays: [5, 15] }, Corporate: { amount: [10_000_000, 250_000_000], tatDays: [5, 15] } },
    baseApproval: 0.7, disburses: true, emi: null,
  },
};

export const PRODUCT_MIX: Record<Segment, Weighted<Product>> = {
  Retail: [['personal_loan', 30], ['credit_card', 25], ['gold_loan', 15], ['auto_loan', 15], ['home_loan', 15]],
  SME: [['business_loan', 40], ['working_capital', 35], ['overdraft', 25]],
  Corporate: [['working_capital', 40], ['term_loan', 35], ['overdraft', 25]],
};

/** Product demand multipliers by month index: festive (Oct–Nov), Akshaya Tritiya (Apr–May), FY-end (Mar). */
export const PRODUCT_SEASONALITY: Partial<Record<Product, Partial<Record<number, number>>>> = {
  auto_loan: { 6: 1.8, 7: 1.8 },
  personal_loan: { 6: 1.4, 7: 1.5 },
  credit_card: { 6: 1.5, 7: 1.4 },
  gold_loan: { 0: 1.4, 1: 1.3, 6: 1.4, 7: 1.3 },
  home_loan: { 11: 1.3 },
  term_loan: { 11: 1.4 },
};

/** Approval multipliers by month index: unsecured credit tightened in Jul–Aug. */
export const APPROVAL_POLICY: Partial<Record<Product, Partial<Record<number, number>>>> = {
  personal_loan: { 3: 0.75, 4: 0.75 },
  credit_card: { 3: 0.75, 4: 0.75 },
};

export const RISK_APPROVAL_FACTOR: Record<RiskRating, number> = { low: 1.15, medium: 1, high: 0.55 };
export const WITHDRAWAL_RATE: Record<Segment, number> = { Retail: 0.04, SME: 0.03, Corporate: 0.02 };
/** Share of approved loans the customer never draws down. */
export const NOT_TAKEN_UP_RATE = 0.06;
export const DISBURSAL_LAG_DAYS: Record<Segment, Range> = { Retail: [0, 5], SME: [2, 10], Corporate: [5, 20] };
/** Share of applications sourced at the customer's home branch. */
export const HOME_BRANCH_SOURCING = 0.85;

export const APPLICATION_CHANNELS: Record<Segment, Weighted<ApplicationChannel>> = {
  Retail: [['mobile', 35], ['branch', 30], ['online', 20], ['dsa', 15]],
  SME: [['branch', 45], ['online', 20], ['dsa', 20], ['relationship_manager', 15]],
  Corporate: [['relationship_manager', 80], ['branch', 20]],
};

/** Application volume shape by month (Apr→Mar), before growth. */
export const APPLICATION_SEASONALITY: Record<Segment, readonly number[]> = {
  Retail: [0.85, 0.9, 0.95, 0.8, 0.85, 1.05, 1.45, 1.5, 1.0, 0.95, 0.95, 1.05],
  SME: [0.9, 0.95, 1.0, 0.85, 0.9, 1.15, 1.0, 0.95, 1.05, 1.05, 1.1, 1.45],
  Corporate: [0.9, 0.9, 1.1, 0.9, 0.85, 1.25, 0.9, 0.85, 1.1, 1.0, 1.05, 1.6],
};

/** Transaction volume shape by month (Apr→Mar), before growth. */
export const TXN_SEASONALITY: Record<Segment, readonly number[]> = {
  Retail: [0.92, 0.95, 0.97, 0.9, 0.93, 1.0, 1.3, 1.35, 1.05, 1.0, 0.98, 1.08],
  SME: [0.9, 0.95, 1.0, 0.92, 0.95, 1.1, 1.1, 1.05, 1.0, 1.0, 1.05, 1.4],
  Corporate: [0.85, 0.95, 1.05, 0.95, 0.95, 1.2, 1.0, 0.95, 1.1, 1.0, 1.05, 1.5],
};

/** Month-on-month organic growth applied on top of seasonality. */
export const MONTHLY_GROWTH = 0.02;

// ---------------------------------------------------------------- transactions

export interface CategorySpec {
  category: TxnCategory;
  weight: number;
  /** Probability the transaction is a credit (0 = always debit, 1 = always credit). */
  creditShare: number;
  channels: Weighted<TxnChannel>;
  amount: Range; // ₹
  step: number; // ₹ rounding granularity (0.01 = paise)
}

const NET: Weighted<TxnChannel> = [['net_banking', 1]];
const SYS: Weighted<TxnChannel> = [['system', 1]];
const EMI: CategorySpec = { category: 'emi_payment', weight: 0, creditShare: 0, channels: SYS, amount: [1, 1], step: 1 };

export const CATEGORY_MIX: Record<Segment, readonly CategorySpec[]> = {
  Retail: [
    { category: 'upi_payment', weight: 36, creditShare: 0.15, channels: [['upi', 1]], amount: [20, 15_000], step: 1 },
    { category: 'card_payment', weight: 13, creditShare: 0, channels: [['card', 1]], amount: [150, 40_000], step: 0.01 },
    { category: 'cash_withdrawal', weight: 9, creditShare: 0, channels: [['atm', 1]], amount: [500, 20_000], step: 500 },
    { category: 'cash_deposit', weight: 4, creditShare: 1, channels: [['branch', 0.6], ['atm', 0.4]], amount: [1_000, 100_000], step: 100 },
    { category: 'salary_credit', weight: 9, creditShare: 1, channels: SYS, amount: [25_000, 250_000], step: 1 },
    { category: 'bill_payment', weight: 8, creditShare: 0, channels: [['mobile_banking', 0.6], ['net_banking', 0.4]], amount: [200, 15_000], step: 0.01 },
    { category: 'imps_transfer', weight: 6, creditShare: 0.4, channels: [['mobile_banking', 1]], amount: [1_000, 200_000], step: 1 },
    { category: 'neft_transfer', weight: 5, creditShare: 0.4, channels: NET, amount: [5_000, 500_000], step: 1 },
    { ...EMI, weight: 6 },
    { category: 'interest_credit', weight: 2, creditShare: 1, channels: SYS, amount: [50, 5_000], step: 0.01 },
    { category: 'service_charge', weight: 2, creditShare: 0, channels: SYS, amount: [10, 1_000], step: 0.01 },
  ],
  SME: [
    { category: 'neft_transfer', weight: 25, creditShare: 0.45, channels: NET, amount: [20_000, 2_500_000], step: 1 },
    { category: 'rtgs_transfer', weight: 12, creditShare: 0.45, channels: NET, amount: [200_000, 10_000_000], step: 1 },
    { category: 'upi_payment', weight: 10, creditShare: 0.5, channels: [['upi', 1]], amount: [500, 100_000], step: 1 },
    { category: 'cash_deposit', weight: 10, creditShare: 1, channels: [['branch', 1]], amount: [10_000, 500_000], step: 100 },
    { category: 'cash_withdrawal', weight: 5, creditShare: 0, channels: [['branch', 1]], amount: [10_000, 200_000], step: 100 },
    { category: 'card_payment', weight: 8, creditShare: 0, channels: [['card', 1]], amount: [1_000, 200_000], step: 0.01 },
    { category: 'imps_transfer', weight: 10, creditShare: 0.45, channels: [['mobile_banking', 0.5], ['net_banking', 0.5]], amount: [5_000, 500_000], step: 1 },
    { category: 'bill_payment', weight: 5, creditShare: 0, channels: NET, amount: [2_000, 100_000], step: 0.01 },
    { ...EMI, weight: 10 },
    { category: 'service_charge', weight: 3, creditShare: 0, channels: SYS, amount: [100, 5_000], step: 0.01 },
    { category: 'interest_credit', weight: 2, creditShare: 1, channels: SYS, amount: [500, 50_000], step: 0.01 },
  ],
  Corporate: [
    { category: 'rtgs_transfer', weight: 40, creditShare: 0.5, channels: NET, amount: [1_000_000, 250_000_000], step: 1 },
    { category: 'neft_transfer', weight: 30, creditShare: 0.45, channels: NET, amount: [100_000, 5_000_000], step: 1 },
    { category: 'imps_transfer', weight: 5, creditShare: 0.4, channels: NET, amount: [50_000, 500_000], step: 1 },
    { ...EMI, weight: 10 },
    { category: 'interest_credit', weight: 5, creditShare: 1, channels: SYS, amount: [10_000, 1_000_000], step: 0.01 },
    { category: 'service_charge', weight: 5, creditShare: 0, channels: SYS, amount: [1_000, 50_000], step: 0.01 },
    { category: 'cash_deposit', weight: 5, creditShare: 1, channels: [['branch', 1]], amount: [100_000, 1_000_000], step: 100 },
  ],
};

/** Days of month on which EMIs are auto-debited (ECS/NACH). */
export const EMI_DEBIT_DAYS = [5, 7, 10] as const;
/** Minimum gap between disbursement and first EMI. */
export const EMI_MIN_GAP_DAYS = 25;

/**
 * Non-success outcome rates; categories not listed always succeed.
 * `pending` = share still in flight at period close; applied only within PENDING_WINDOW_DAYS of FY end.
 */
export const TXN_OUTCOME_RATES: Partial<Record<TxnCategory, { failed: number; reversed: number; pending: number }>> = {
  upi_payment: { failed: 0.04, reversed: 0.005, pending: 0.15 },
  card_payment: { failed: 0.02, reversed: 0.01, pending: 0.2 },
  cash_withdrawal: { failed: 0.015, reversed: 0.003, pending: 0 },
  bill_payment: { failed: 0.015, reversed: 0.005, pending: 0.15 },
  imps_transfer: { failed: 0.012, reversed: 0.004, pending: 0.2 },
  neft_transfer: { failed: 0.008, reversed: 0.002, pending: 0.35 },
  rtgs_transfer: { failed: 0.005, reversed: 0.001, pending: 0.35 },
  emi_payment: { failed: 0.035, reversed: 0, pending: 0 }, // EMI bounces
};
/** Settlement cut-off window: only transactions this close to FY end can still be pending. */
export const PENDING_WINDOW_DAYS = 3;

/** Hour-of-day range [from, to] per channel (IST). */
export const CHANNEL_HOURS: Record<TxnChannel, Range> = {
  branch: [10, 16],
  atm: [6, 23],
  upi: [7, 23],
  card: [9, 22],
  net_banking: [8, 22],
  mobile_banking: [7, 23],
  system: [1, 5],
};
export const DISBURSEMENT_HOURS: Range = [11, 17];
