import { FORWARDED_PATHS, upstreamHeaders } from '@/lib/upstream';

const API_URL = process.env.API_URL ?? 'http://127.0.0.1:4000';
const TIMEOUT_MS = 30_000;

const error = (status: number, code: string, message: string) => Response.json({ error: { code, message } }, { status });

/**
 * Server-side forwarder to the Express API. Replaces a blind rewrite so the service token
 * is attached here and never reaches the browser.
 */
async function forward(request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const path = (await params).path.join('/');
  if (!FORWARDED_PATHS.has(path)) return error(404, 'NOT_FOUND', 'Not found');
  try {
    const upstream = await fetch(`${API_URL}/api/${path}`, {
      method: request.method,
      headers: upstreamHeaders(request.headers, process.env.API_AUTH_TOKEN),
      ...(request.method === 'GET' ? {} : { body: await request.text() }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: 'no-store',
    });
    const headers = new Headers({ 'content-type': upstream.headers.get('content-type') ?? 'application/json' });
    const retryAfter = upstream.headers.get('retry-after');
    if (retryAfter) headers.set('retry-after', retryAfter);
    return new Response(upstream.body, { status: upstream.status, headers });
  } catch {
    return error(502, 'UPSTREAM_UNAVAILABLE', 'The analytics service is unavailable right now. Please try again in a moment.');
  }
}

export { forward as GET, forward as POST };
