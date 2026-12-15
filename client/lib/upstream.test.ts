import { describe, expect, it } from 'vitest';
import { FORWARDED_PATHS, upstreamHeaders } from './upstream';

describe('upstreamHeaders', () => {
  it('attaches the service token and the authenticated user, set server-side', () => {
    const incoming = new Headers({ 'content-type': 'application/json', 'x-cda-user': 'alice' });
    const out = upstreamHeaders(incoming, 'service-token');
    expect(Object.fromEntries(out)).toEqual({
      authorization: 'Bearer service-token',
      'content-type': 'application/json',
      'x-client-id': 'alice',
    });
  });

  it('never forwards browser credentials, cookies or a spoofed client id', () => {
    const incoming = new Headers({
      authorization: 'Basic YWxpY2U6czNjcmV0', cookie: 'session=1', 'x-client-id': 'someone-else', 'x-forwarded-for': '1.2.3.4',
    });
    const out = upstreamHeaders(incoming, undefined);
    expect(Object.fromEntries(out)).toEqual({ 'x-client-id': 'anonymous' });
  });
});

describe('FORWARDED_PATHS', () => {
  it('exposes only the analytics query and health check, not the debug or legacy routes', () => {
    expect([...FORWARDED_PATHS].sort()).toEqual(['analytics/query', 'health']);
  });
});
