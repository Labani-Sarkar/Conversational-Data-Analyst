/** Display formatting shared by server answers and the client. Money is integer paise. */

export const METRIC_UNITS = ['count', 'percent', 'paise'] as const;
export type MetricUnit = (typeof METRIC_UNITS)[number];

const PAISE_PER_RUPEE = 100;
const PAISE_PER_LAKH = 1e5 * PAISE_PER_RUPEE;
const PAISE_PER_CRORE = 1e7 * PAISE_PER_RUPEE;

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 });
const integer = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });

/** ₹1,23,456.78 (Indian digit grouping). */
export function formatINR(paise: number): string {
  return inr.format(paise / PAISE_PER_RUPEE);
}

/** ₹12.34 Cr / ₹4.50 L / ₹9,999.50: how Indian banking reports amounts. */
export function formatCompactINR(paise: number): string {
  const abs = Math.abs(paise);
  if (abs >= PAISE_PER_CRORE) return `₹${(paise / PAISE_PER_CRORE).toFixed(2)} Cr`;
  if (abs >= PAISE_PER_LAKH) return `₹${(paise / PAISE_PER_LAKH).toFixed(2)} L`;
  return formatINR(paise);
}

export function formatMetricValue(value: number | null, unit: MetricUnit): string {
  if (value === null) return 'n/a';
  switch (unit) {
    case 'count':
      return integer.format(value);
    case 'percent':
      return `${value.toFixed(1)}%`;
    case 'paise':
      return formatCompactINR(value);
  }
}
