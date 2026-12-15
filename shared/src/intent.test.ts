import { describe, expect, it } from 'vitest';
import { IntentResultSchema } from './intent.js';

describe('IntentResultSchema', () => {
  it('fills defaults for a minimal query intent', () => {
    const parsed = IntentResultSchema.parse({ kind: 'query', intent: { metric: 'approval_rate' } });
    expect(parsed).toEqual({
      kind: 'query',
      intent: { metric: 'approval_rate', groupBy: [], filters: [], timeRange: null, sort: null, limit: null },
      assumptions: [],
    });
  });

  it('rejects unknown keys, so providers cannot smuggle SQL', () => {
    const r = IntentResultSchema.safeParse({
      kind: 'query',
      intent: { metric: 'approval_rate', sql: 'SELECT * FROM customers' },
    });
    expect(r.success).toBe(false);
  });

  it('rejects unknown metrics and inverted time ranges', () => {
    expect(IntentResultSchema.safeParse({ kind: 'query', intent: { metric: 'profit' } }).success).toBe(false);
    expect(
      IntentResultSchema.safeParse({
        kind: 'query',
        intent: { metric: 'transaction_count', timeRange: { from: '2026-03', to: '2025-04' } },
      }).success,
    ).toBe(false);
  });
});
