import { z } from 'zod';

export const ChatRequestSchema = z.object({
  question: z.string().trim().min(1, 'Question is required').max(1000),
});
export type ChatRequest = z.infer<typeof ChatRequestSchema>;

const CellSchema = z.union([z.string(), z.number(), z.null()]);

export const TableResultSchema = z.object({
  columns: z.array(z.string()),
  rows: z.array(z.record(z.string(), CellSchema)),
});
export type TableResult = z.infer<typeof TableResultSchema>;

export const ChartSpecSchema = z.object({
  type: z.enum(['bar', 'line']),
  xKey: z.string(),
  yKeys: z.array(z.string()).min(1),
});
export type ChartSpec = z.infer<typeof ChartSpecSchema>;

export const ChatResponseSchema = z.object({
  answer: z.string(),
  sql: z.string().nullable(),
  table: TableResultSchema.nullable(),
  chart: ChartSpecSchema.nullable(),
});
export type ChatResponse = z.infer<typeof ChatResponseSchema>;
