import type { TimeRange } from '@cda/shared';
import {
  addMonths, fiscalQuarter, fiscalQuarterOf, fiscalYear, fiscalYearEnd, formatMonth, formatRange, ym,
} from '../../time.js';
import { parseCount } from './text.js';

export interface TimeParse {
  range: TimeRange;
  consumed: Set<number>;
  assumptions: string[];
}

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6,
  jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10,
  nov: 11, november: 11, dec: 12, december: 12,
};
const ORDINAL_QUARTERS: Record<string, number> = { first: 1, second: 2, third: 3, fourth: 4 };
const PREPOSITIONS = new Set(['in', 'during', 'for', 'since', 'from', 'of', 'between', 'to', 'until', 'till', 'through', 'and', 'after', 'before', 'on']);
const OPEN_START = new Set(['since', 'after', 'starting', 'from']);
const OPEN_END = new Set(['until', 'till', 'before', 'through', 'upto']);
const PREVIOUS = new Set(['last', 'previous', 'prior', 'past']);
const CURRENT = new Set(['this', 'current', 'latest', 'recent']);
const isYear = (t: string | undefined) => !!t && /^20[0-9]{2}$/.test(t);

const span = (start: number, length: number) => new Set(Array.from({ length }, (_, k) => start + k));

/** Latest occurrence of `month` (1–12) on or before `anchor`. */
function latestMonth(month: number, anchor: string): string {
  const year = Number(anchor.slice(0, 4));
  const candidate = ym(year, month);
  return candidate <= anchor ? candidate : ym(year - 1, month);
}

/** Parses "fy26", "fy 2026", "fy25 26", "fy 2025 26", "fiscal year 2025 26" at i. */
function parseFiscalYear(t: string[], i: number): { endYear: number; length: number } | null {
  let j = i;
  let nums: string[] = [];
  const glued = /^fy(\d{2}|\d{4})$/.exec(t[j] ?? '');
  if (glued) {
    nums = [glued[1]!];
    j += 1;
  } else if (t[j] === 'fy') {
    j += 1;
  } else if ((t[j] === 'fiscal' || t[j] === 'financial') && t[j + 1] === 'year') {
    j += 2;
  } else {
    return null;
  }
  while (nums.length < 2 && /^\d{2}(\d{2})?$/.test(t[j] ?? '')) nums.push(t[j++]!);
  if (nums.length === 0) return null;
  const last = nums[nums.length - 1]!;
  const endYear = nums.length === 2 ? 2000 + Number(last.slice(-2)) : last.length === 2 ? 2000 + Number(last) : Number(last);
  return { endYear, length: j - i };
}

interface MonthMention { month: number; year: number | null; start: number; length: number }

function monthMentions(t: string[]): MonthMention[] {
  const out: MonthMention[] = [];
  for (let i = 0; i < t.length; i++) {
    const month = MONTHS[t[i]!];
    if (!month) continue;
    const hasYear = isYear(t[i + 1]);
    // "may" is usually a verb: require a year or a preceding preposition.
    if (t[i] === 'may' && !hasYear && !PREPOSITIONS.has(t[i - 1] ?? '')) continue;
    out.push({ month, year: hasYear ? Number(t[i + 1]) : null, start: i, length: hasYear ? 2 : 1 });
  }
  return out;
}

/**
 * Extracts one time range from tokens. Relative expressions are anchored to the
 * latest month in the data; quarters/halves follow the Indian fiscal year (Apr–Mar).
 */
export function parseTime(t: string[], dataRange: TimeRange): TimeParse | null {
  const anchor = dataRange.to;
  const anchored = `Relative dates are anchored to the latest data month (${formatMonth(anchor)}).`;
  const fyNow = fiscalYearEnd(anchor);
  const result = (range: TimeRange, consumed: Set<number>, ...assumptions: string[]): TimeParse => ({ range, consumed, assumptions });

  for (let i = 0; i < t.length; i++) {
    const w = t[i]!;
    const next = t[i + 1];

    // last/past N months|quarters
    const n = parseCount(next);
    if (PREVIOUS.has(w) && n !== null && /^(month|months|quarter|quarters)$/.test(t[i + 2] ?? '')) {
      const months = t[i + 2]!.startsWith('quarter') ? n * 3 : n;
      return result({ from: addMonths(anchor, -(months - 1)), to: anchor }, span(i, 3), anchored);
    }
    // last/this month|quarter|year (optionally "most recent", "fiscal/financial year")
    if (PREVIOUS.has(w) || CURRENT.has(w)) {
      const isPrev = PREVIOUS.has(w);
      const start = t[i - 1] === 'most' ? i - 1 : i;
      let unitIdx = i + 1;
      if (t[unitIdx] === 'fiscal' || t[unitIdx] === 'financial') unitIdx++;
      const unit = t[unitIdx];
      const consumed = span(start, unitIdx - start + 1);
      if (unit === 'month') return result(isPrev ? { from: addMonths(anchor, -1), to: addMonths(anchor, -1) } : { from: anchor, to: anchor }, consumed, anchored);
      if (unit === 'quarter') {
        const cur = fiscalQuarterOf(anchor);
        const q = isPrev ? (cur.q === 1 ? { q: 4, endYear: cur.endYear - 1 } : { q: cur.q - 1, endYear: cur.endYear }) : cur;
        return result(fiscalQuarter(q.q, q.endYear), consumed, anchored, `Quarters follow the Indian fiscal year (Q${q.q} FY${String(q.endYear).slice(2)}).`);
      }
      if (unit === 'year' || unit === 'fy') {
        const endYear = isPrev ? fyNow - 1 : fyNow;
        const fy = fiscalYear(endYear);
        return result(isPrev ? fy : { from: fy.from, to: anchor }, consumed, anchored, `"Year" read as fiscal year FY${String(endYear - 1).slice(2)}-${String(endYear).slice(2)}.`);
      }
    }
    if (w === 'ytd' || (w === 'year' && next === 'to' && t[i + 2] === 'date')) {
      return result({ from: fiscalYear(fyNow).from, to: anchor }, span(i, w === 'ytd' ? 1 : 3), anchored);
    }

    // Q1–Q4 / "third quarter", with optional FY or calendar year
    const qMatch = /^q([1-4])$/.exec(w);
    const quarterN = w === 'quarter' ? parseCount(next) : null; // "quarter 3", "quarter three"
    const q = qMatch ? Number(qMatch[1])
      : ORDINAL_QUARTERS[w] && next === 'quarter' ? ORDINAL_QUARTERS[w]!
      : quarterN !== null && quarterN <= 4 ? quarterN : null;
    if (q) {
      const after = i + (qMatch ? 1 : 2);
      const fy = parseFiscalYear(t, after);
      if (fy) return result(fiscalQuarter(q, fy.endYear), span(i, after - i + fy.length), `Q${q} read as fiscal Q${q} of FY${String(fy.endYear).slice(2)}.`);
      if (isYear(t[after])) {
        const year = Number(t[after]);
        const from = ym(year, (q - 1) * 3 + 1);
        return result({ from, to: addMonths(from, 2) }, span(i, after - i + 1), `Q${q} ${year} read as a calendar quarter.`);
      }
      const range = fiscalQuarter(q, fyNow);
      return result(range, span(i, after - i), `Q${q} read as Indian fiscal Q${q} (${formatRange(range)}).`);
    }

    // H1/H2, first/second half
    const half = w === 'h1' || (w === 'first' && next === 'half') ? 1 : w === 'h2' || (w === 'second' && next === 'half') ? 2 : null;
    if (half) {
      const fy = fiscalYear(fyNow);
      const range = half === 1 ? { from: fy.from, to: addMonths(fy.from, 5) } : { from: addMonths(fy.from, 6), to: fy.to };
      return result(range, span(i, w.startsWith('h') ? 1 : 2), `H${half} read as fiscal half (${formatRange(range)}).`);
    }

    // Explicit fiscal year
    const fy = parseFiscalYear(t, i);
    if (fy) return result(fiscalYear(fy.endYear), span(i, fy.length));
  }

  // Month names: ranges, open-ended, or single months
  const mentions = monthMentions(t);
  if (mentions.length > 0) {
    const notes: string[] = [];
    const resolve = (m: MonthMention, ceiling: string) => {
      if (m.year !== null) return ym(m.year, m.month);
      const resolved = latestMonth(m.month, ceiling);
      notes.push(`"${t[m.start]}" read as ${formatMonth(resolved)} (most recent in the data).`);
      return resolved;
    };
    const first = mentions[0]!;
    const consumed = span(first.start, first.length);
    if (mentions.length >= 2) {
      const second = mentions[1]!;
      for (const k of span(second.start, second.length)) consumed.add(k);
      const to = resolve(second, anchor);
      const from = first.year !== null ? ym(first.year, first.month) : latestMonth(first.month, to);
      if (first.year === null) notes.push(`"${t[first.start]}" read as ${formatMonth(from)}.`);
      return result(from <= to ? { from, to } : { from: to, to: from }, consumed, ...notes);
    }
    const month = resolve(first, anchor);
    const before = t[first.start - 1] ?? '';
    if (OPEN_START.has(before)) {
      const from = before === 'after' ? addMonths(month, 1) : month;
      return result({ from, to: anchor }, consumed, ...notes);
    }
    if (OPEN_END.has(before) || (before === 'to' && t[first.start - 2] === 'up')) {
      const to = before === 'before' ? addMonths(month, -1) : month;
      return result({ from: dataRange.from, to }, consumed, ...notes);
    }
    return result({ from: month, to: month }, consumed, ...notes);
  }

  // Bare calendar year
  const yearIdx = t.findIndex((w, i) => isYear(w) && t[i - 1] !== 'fy');
  if (yearIdx >= 0) {
    const year = Number(t[yearIdx]);
    return result({ from: ym(year, 1), to: ym(year, 12) }, span(yearIdx, 1), `${year} read as calendar year (Jan–Dec ${year}).`);
  }
  return null;
}
