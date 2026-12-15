import { NextResponse, type NextRequest } from 'next/server';
import { authorize, parseUsers, USER_HEADER } from './lib/auth';

const users = parseUsers(process.env.APP_BASIC_AUTH);

/** Sign-in gate for every page and API call. */
export function proxy(request: NextRequest) {
  const decision = authorize(request.headers.get('authorization'), users, process.env.NODE_ENV === 'production');
  if (decision.kind === 'misconfigured') {
    return new NextResponse('Sign-in is not configured.', { status: 503 });
  }
  if (decision.kind === 'challenge') {
    return new NextResponse('Authentication required.', {
      status: 401,
      headers: { 'WWW-Authenticate': 'Basic realm="Data Analyst", charset="UTF-8"' },
    });
  }
  // Overwrite (never trust) any user header the browser sent.
  const headers = new Headers(request.headers);
  headers.set(USER_HEADER, decision.user);
  return NextResponse.next({ request: { headers } });
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
