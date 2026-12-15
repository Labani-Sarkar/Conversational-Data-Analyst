import type { TimeRange } from '@cda/shared';

/** Month arithmetic on `YYYY-MM` strings, plus Indian fiscal-year (Apr–Mar) helpers. */

const MONTH_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

export function toIndex(ym: string): number {
  return Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1;
}

export function fromIndex(index: number): string {
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}

export const addMonths = (ym: string, n: number) => fromIndex(toIndex(ym) + n);
export const ym = (year: number, month: number) => fromIndex(year * 12 + month - 1);

export function formatMonth(value: string): string {
  return `${MONTH_ABBR[Number(value.slice(5, 7)) - 1]} ${value.slice(0, 4)}`;
}

export function formatRange(range: TimeRange): string {
  return range.from === range.to ? formatMonth(range.from) : `${formatMonth(range.from)} – ${formatMonth(range.to)}`;
}

/** Calendar year in which the fiscal year containing `value` ends (FY Apr 2025–Mar 2026 → 2026). */
export function fiscalYearEnd(value: string): number {
  const year = Number(value.slice(0, 4));
  return Number(value.slice(5, 7)) >= 4 ? year + 1 : year;
}

export function fiscalYear(endYear: number): TimeRange {
  return { from: ym(endYear - 1, 4), to: ym(endYear, 3) };
}

/** Fiscal quarter q (1–4) of the FY ending in `endYear`. Q1 = Apr–Jun. */
export function fiscalQuarter(q: number, endYear: number): TimeRange {
  const from = addMonths(ym(endYear - 1, 4), (q - 1) * 3);
  return { from, to: addMonths(from, 2) };
}

export function fiscalQuarterOf(value: string): { q: number; endYear: number } {
  const offset = (toIndex(value) - toIndex(ym(fiscalYearEnd(value) - 1, 4))) % 12;
  return { q: Math.floor(offset / 3) + 1, endYear: fiscalYearEnd(value) };
}

/** Clip `range` to `bounds`; null when they don't overlap. */
export function clipRange(range: TimeRange, bounds: TimeRange): TimeRange | null {
  const from = range.from > bounds.from ? range.from : bounds.from;
  const to = range.to < bounds.to ? range.to : bounds.to;
  return from <= to ? { from, to } : null;
}
