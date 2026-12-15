/** Indian financial year 2025-26. Fixed dates keep the seed deterministic. */
export const FY_START = '2025-04-01';
export const FY_END = '2026-03-31';

export interface Month {
  key: string; // YYYY-MM
  year: number;
  month: number; // 1-12
  days: number;
}

const pad = (n: number, width = 2) => String(n).padStart(width, '0');
const DAY_MS = 86_400_000;
const toMs = (date: string) => Date.parse(`${date}T00:00:00Z`);

export const FY_MONTHS: readonly Month[] = Array.from({ length: 12 }, (_, i) => {
  const d = new Date(Date.UTC(2025, 3 + i, 1));
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth() + 1;
  return { key: `${year}-${pad(month)}`, year, month, days: new Date(Date.UTC(year, month, 0)).getUTCDate() };
});

export function isoDate(year: number, month: number, day: number): string {
  return `${year}-${pad(month)}-${pad(day)}`;
}

export function addDays(date: string, days: number): string {
  return new Date(toMs(date) + days * DAY_MS).toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((toMs(to) - toMs(from)) / DAY_MS);
}

export function timestamp(date: string, h: number, m: number, s: number): string {
  return `${date} ${pad(h)}:${pad(m)}:${pad(s)}`;
}

export { pad };
