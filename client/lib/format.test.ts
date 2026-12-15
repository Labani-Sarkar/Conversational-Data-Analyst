import { describe, expect, it } from 'vitest';
import type { Column } from '@cda/shared';
import { dimensionLabel, exportFilename, formatAxis, formatCell, humanize, toCsv, toTsv } from './format';

const col = (over: Partial<Column>): Column => ({ key: 'x', label: 'X', role: 'metric', type: 'number', unit: 'count', ...over });

describe('labels and formatting', () => {
  it('humanizes codes and months', () => {
    expect(humanize('upi_payment')).toBe('UPI payment');
    expect(humanize('home_loan')).toBe('Home loan');
    expect(dimensionLabel('month', '2025-10')).toBe('Oct 2025');
    expect(dimensionLabel('product', 'credit_card')).toBe('Credit card');
  });

  it('formats cells precisely in tables and compactly elsewhere', () => {
    const money = col({ unit: 'paise' });
    expect(formatCell(money, 12_345_678_90)).toBe('₹1,23,45,678.90');
    expect(formatCell(money, 12_345_678_90, 'compact')).toBe('₹1.23 Cr');
    expect(formatCell(col({ unit: 'percent' }), null)).toBe('—');
    expect(formatAxis(2_50_00_000_00, 'paise')).toBe('₹2.5 Cr');
    expect(formatAxis(45.6, 'percent')).toBe('46%');
  });
});

describe('export', () => {
  const res = {
    columns: [col({ key: 'customer', label: 'Customer', role: 'dimension', type: 'string', unit: null }), col({ key: 'v', label: 'Value', unit: 'paise' }), col({ key: 'r', label: 'Rate', unit: 'percent' })],
    rows: [
      { customer: 'Shah, Mehta & "Sons"', v: 12_345, r: 40.5 },
      { customer: '=HYPERLINK("x")', v: null, r: null },
    ],
  };

  it('writes RFC 4180 CSV with rupees and formula-injection protection', () => {
    expect(toCsv(res)).toBe(
      'Customer,Value (INR),Rate (%)\r\n"Shah, Mehta & ""Sons""",123.45,40.5\r\n"\'=HYPERLINK(""x"")",,\r\n',
    );
  });

  it('writes TSV for clipboard paste', () => {
    expect(toTsv(res).split('\n')[0]).toBe('Customer\tValue (INR)\tRate (%)');
  });

  it('builds safe filenames', () => {
    expect(exportFilename('Approval rate by segment', new Date('2026-01-02T00:00:00Z'))).toBe('approval-rate-by-segment-2026-01-02.csv');
  });
});
