import { ApiErrorSchema, ChatResponseSchema, type ChatRequest, type ChatResponse } from '@cda/shared';

export class ApiClientError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** POST a question; validates the response against the shared contract. */
export async function askQuestion(
  req: ChatRequest,
  fetchImpl: typeof fetch = fetch,
): Promise<ChatResponse> {
  const res = await fetchImpl('/api/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(req),
  });
  const json: unknown = await res.json().catch(() => null);

  if (!res.ok) {
    const err = ApiErrorSchema.safeParse(json);
    throw err.success
      ? new ApiClientError(res.status, err.data.error.code, err.data.error.message)
      : new ApiClientError(res.status, 'UNKNOWN', `Request failed (${res.status})`);
  }
  return ChatResponseSchema.parse(json);
}
