import { describe, expect, it } from 'vitest';
import { ChatRequestSchema, ChatResponseSchema } from './chat.js';

describe('ChatRequestSchema', () => {
  it('trims and accepts a question', () => {
    expect(ChatRequestSchema.parse({ question: '  total deposits?  ' })).toEqual({
      question: 'total deposits?',
    });
  });

  it('rejects an empty question', () => {
    expect(ChatRequestSchema.safeParse({ question: '   ' }).success).toBe(false);
  });
});

describe('ChatResponseSchema', () => {
  it('accepts a minimal answer-only response', () => {
    const res = { answer: 'hi', sql: null, table: null, chart: null };
    expect(ChatResponseSchema.parse(res)).toEqual(res);
  });
});
