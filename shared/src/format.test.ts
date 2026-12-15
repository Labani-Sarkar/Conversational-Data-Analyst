import { describe, expect, it } from 'vitest';
import { formatCompactINR, formatINR, formatMetricValue } from './format.js';

describe('INR formatting', () => {
  it('uses Indian grouping and lakh/crore units', () => {
    expect(formatINR(12_345_678_90)).toBe('₹1,23,45,678.90');
    expect(formatCompactINR(2_50_00_000_00)).toBe('₹2.50 Cr');
    expect(formatCompactINR(4_50_000_00)).toBe('₹4.50 L');
    expect(formatCompactINR(99_950)).toBe('₹999.50');
  });

  it('formats metric values by unit, including missing values', () => {
    expect(formatMetricValue(1234, 'count')).toBe('1,234');
    expect(formatMetricValue(59.126, 'percent')).toBe('59.1%');
    expect(formatMetricValue(null, 'percent')).toBe('n/a');
  });
});
