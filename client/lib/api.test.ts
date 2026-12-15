import { describe, expect, it, vi } from 'vitest';
import { ApiClientError, queryAnalytics } from './api';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const meta = { provider: 'mock', executedAt: '2026-01-01T00:00:00.000Z', durationMs: { parse: 1, query: null, total: 1 } };

describe('queryAnalytics', () => {
  it('returns a contract-valid response', async () => {
    const body = { status: 'clarification', question: 'q', message: 'Which?', options: ['A', 'B'], meta };
    const fetchImpl = vi.fn().mockResolvedValue(json(200, body));
    await expect(queryAnalytics('q', { fetchImpl })).resolves.toEqual(body);
    expect(fetchImpl).toHaveBeenCalledWith('/api/analytics/query', expect.objectContaining({ method: 'POST' }));
  });

  it('maps API errors to ApiClientError', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json(500, { error: { code: 'QUERY_FAILED', message: 'nope' } }));
    await expect(queryAnalytics('q', { fetchImpl })).rejects.toMatchObject({ status: 500, code: 'QUERY_FAILED' });
  });

  it('maps network failures and non-JSON errors to friendly codes', async () => {
    await expect(queryAnalytics('q', { fetchImpl: vi.fn().mockRejectedValue(new TypeError('fetch failed')) })).rejects.toMatchObject({ code: 'NETWORK' });
    const html = vi.fn().mockResolvedValue(new Response('<html>Bad gateway</html>', { status: 502 }));
    await expect(queryAnalytics('q', { fetchImpl: html })).rejects.toMatchObject({ code: 'UNAVAILABLE' });
  });

  it('rejects responses that violate the contract', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json(200, { status: 'answered' }));
    await expect(queryAnalytics('q', { fetchImpl })).rejects.toBeInstanceOf(ApiClientError);
  });

  it('lets aborts propagate', async () => {
    const abort = new DOMException('aborted', 'AbortError');
    await expect(queryAnalytics('q', { fetchImpl: vi.fn().mockRejectedValue(abort) })).rejects.toBe(abort);
  });
});
