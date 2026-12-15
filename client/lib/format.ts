import { formatCompactINR, formatINR, formatMetricValue, type AnsweredResponse, type Cell, type Column, type MetricUnit } from '@cda/shared';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ACRONYMS = new Set(['upi', 'neft', 'rtgs', 'imps', 'emi', 'sme']);

export const formatMonthKey = (ym: string) => `${MONTHS[Number(ym.slice(5, 7)) - 1] ?? ym} ${ym.slice(0, 4)}`;

/** "home_loan" → "Home loan", "upi_payment" → "UPI payment". */
export function humanize(code: string): string {
  const words = code.split('_').map((w) => (ACRONYMS.has(w) ? w.toUpperCase() : w));
  const first = words[0] ?? '';
  return [first.charAt(0).toUpperCase() + first.slice(1), ...words.slice(1)].join(' ');
}

/** Display label for a dimension value. */
export function dimensionLabel(key: string, value: Cell | undefined): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'number') return String(value);
  if (key === 'month' && /^\d{4}-\d{2}$/.test(value)) return formatMonthKey(value);
  if (key === 'product' || key === 'category') return humanize(value);
  return value;
}

/** Precise value for tables (full rupees), compact for KPIs/charts. */
export function formatCell(column: Column, value: Cell | undefined, mode: 'precise' | 'compact' = 'precise'): string {
  if (column.role === 'dimension') return dimensionLabel(column.key, value);
  if (value === null || value === undefined) return '—';
  if (typeof value !== 'number') return String(value);
  if (column.unit === 'paise') return mode === 'precise' ? formatINR(value) : formatCompactINR(value);
  return formatMetricValue(value, column.unit ?? 'count');
}

/** Short axis tick labels. */
export function formatAxis(value: number, unit: MetricUnit): string {
  if (unit === 'percent') return `${Math.round(value)}%`;
  if (unit === 'paise') {
    const rupees = value / 100;
    if (Math.abs(rupees) >= 1e7) return `₹${+(rupees / 1e7).toFixed(1)} Cr`;
    if (Math.abs(rupees) >= 1e5) return `₹${+(rupees / 1e5).toFixed(1)} L`;
    if (Math.abs(rupees) >= 1e3) return `₹${+(rupees / 1e3).toFixed(1)}K`;
    return `₹${Math.round(rupees)}`;
  }
  return new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 }).format(value);
}

// ---------------------------------------------------------------- export

/** Export values: money as rupees (2 dp), dimensions as readable labels. */
function exportHeader(c: Column): string {
  return c.unit === 'paise' ? `${c.label} (INR)` : c.unit === 'percent' ? `${c.label} (%)` : c.label;
}
function exportValue(c: Column, v: Cell | undefined): string {
  if (v === null || v === undefined) return '';
  if (c.role === 'dimension') return dimensionLabel(c.key, v);
  if (typeof v === 'number' && c.unit === 'paise') return (v / 100).toFixed(2);
  return String(v);
}

/** Neutralise spreadsheet formula injection, then quote per RFC 4180. */
function csvField(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) && Number.isNaN(Number(value)) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export function toCsv(res: Pick<AnsweredResponse, 'columns' | 'rows'>): string {
  const lines = [res.columns.map((c) => csvField(exportHeader(c))).join(',')];
  for (const row of res.rows) lines.push(res.columns.map((c) => csvField(exportValue(c, row[c.key]))).join(','));
  return `${lines.join('\r\n')}\r\n`;
}

/** Tab-separated, for pasting into spreadsheets. */
export function toTsv(res: Pick<AnsweredResponse, 'columns' | 'rows'>): string {
  const clean = (s: string) => s.replace(/[\t\r\n]+/g, ' ');
  const lines = [res.columns.map((c) => clean(exportHeader(c))).join('\t')];
  for (const row of res.rows) lines.push(res.columns.map((c) => clean(exportValue(c, row[c.key]))).join('\t'));
  return lines.join('\n');
}

export function exportFilename(title: string, date = new Date()): string {
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'analytics';
  return `${slug}-${date.toISOString().slice(0, 10)}.csv`;
}
