import type { ChatRequest, ChatResponse } from '@cda/shared';
import type { Db } from '../db/client.js';

export interface Analyst {
  answer(req: ChatRequest): Promise<ChatResponse>;
}

/**
 * Placeholder analyst: returns a fixed monthly summary so the end-to-end
 * pipeline (validation → SQL → table → chart) is exercised. Replace with
 * NL→SQL in a later step.
 */
export function createStubAnalyst(db: Db): Analyst {
  const sql = `
    SELECT substr(applied_on, 1, 7) AS month,
           COUNT(*) AS applications,
           SUM(status IN ('approved', 'disbursed')) AS approved
    FROM applications
    GROUP BY month
    ORDER BY month`.trim();

  return {
    async answer({ question }) {
      const rows = db.prepare(sql).all() as Record<string, string | number | null>[];
      return {
        answer: `I can't interpret "${question}" yet — here are monthly loan applications vs approvals as a sample.`,
        sql,
        table: { columns: ['month', 'applications', 'approved'], rows },
        chart: { type: 'bar', xKey: 'month', yKeys: ['applications', 'approved'] },
      };
    },
  };
}
