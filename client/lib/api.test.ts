import { describe, expect, it, vi } from 'vitest';
import { ApiClientError, askQuestion } from './api';

const jsonResponse = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('askQuestion', () => {
  it('returns a parsed response', async () => {
    const body = { answer: 'ok', sql: null, table: null, chart: null };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(200, body));
    await expect(askQuestion({ question: 'q' }, fetchImpl)).resolves.toEqual(body);
    expect(fetchImpl).toHaveBeenCalledWith('/api/chat', expect.objectContaining({ method: 'POST' }));
  });

  it('maps API errors to ApiClientError', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(jsonResponse(400, { error: { code: 'VALIDATION_ERROR', message: 'bad' } }));
    await expect(askQuestion({ question: 'q' }, fetchImpl)).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      status: 400,
    });
  });

  it('rejects a response that violates the contract', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(200, { answer: 1 }));
    await expect(askQuestion({ question: 'q' }, fetchImpl)).rejects.not.toBeInstanceOf(ApiClientError);
  });
});
