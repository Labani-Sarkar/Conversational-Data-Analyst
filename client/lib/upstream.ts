import { USER_HEADER } from './auth';

/**
 * Builds the headers for a call to the Express API. Nothing from the browser is passed
 * through except the content type: the service token and client id are set here, server-side.
 */
export function upstreamHeaders(incoming: Headers, token: string | undefined): Headers {
  const headers = new Headers();
  const contentType = incoming.get('content-type');
  if (contentType) headers.set('content-type', contentType);
  if (token) headers.set('authorization', `Bearer ${token}`);
  headers.set('x-client-id', incoming.get(USER_HEADER) ?? 'anonymous');
  return headers;
}

/** Only these API paths are reachable through the Next.js server. */
export const FORWARDED_PATHS = new Set(['analytics/query', 'health']);
