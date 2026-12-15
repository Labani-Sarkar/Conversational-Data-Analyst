import { AnalyticsResponseSchema, ApiErrorSchema, type AnalyticsResponse } from '@cda/shared';

export class ApiClientError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const UNAVAILABLE = 'The analytics service is unavailable right now. Please try again in a moment.';

/** POST a question to the analytics API; the response is validated against the shared contract. */
export async function queryAnalytics(
  question: string,
  { signal, fetchImpl = fetch }: { signal?: AbortSignal; fetchImpl?: typeof fetch } = {},
): Promise<AnalyticsResponse> {
  let res: Response;
  try {
    res = await fetchImpl('/api/analytics/query', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ question }),
      signal: signal ?? null,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new ApiClientError(0, 'NETWORK', 'Could not reach the analytics service. Check your connection and try again.');
  }

  const json: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const apiError = ApiErrorSchema.safeParse(json);
    if (apiError.success) throw new ApiClientError(res.status, apiError.data.error.code, apiError.data.error.message);
    throw new ApiClientError(res.status, 'UNAVAILABLE', UNAVAILABLE);
  }
  const parsed = AnalyticsResponseSchema.safeParse(json);
  if (!parsed.success) throw new ApiClientError(res.status, 'INVALID_RESPONSE', 'The server returned an unexpected response.');
  return parsed.data;
}
