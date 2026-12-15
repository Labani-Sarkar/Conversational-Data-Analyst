import { timingSafeEqual } from 'node:crypto';

/** Server-only. Parses APP_BASIC_AUTH="alice:secret1,bob:secret2" into user → password. */
export function parseUsers(raw: string | undefined): Map<string, string> {
  const users = new Map<string, string>();
  for (const entry of (raw ?? '').split(',')) {
    const i = entry.indexOf(':');
    if (i <= 0) continue;
    const user = entry.slice(0, i).trim();
    const password = entry.slice(i + 1);
    if (user && password) users.set(user, password);
  }
  return users;
}

const same = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  // Compare against itself on a length mismatch so timing doesn't reveal the length.
  return timingSafeEqual(x, x.length === y.length ? y : x) && x.length === y.length;
};

export type AuthDecision =
  | { kind: 'allow'; user: string }
  | { kind: 'challenge' }
  | { kind: 'misconfigured' };

/**
 * Basic-auth gate in front of the whole app. With no users configured, development is open
 * (as "anonymous") but production fails closed.
 */
export function authorize(header: string | null, users: Map<string, string>, production: boolean): AuthDecision {
  if (users.size === 0) return production ? { kind: 'misconfigured' } : { kind: 'allow', user: 'anonymous' };
  if (!header?.startsWith('Basic ')) return { kind: 'challenge' };
  let decoded: string;
  try {
    decoded = Buffer.from(header.slice(6), 'base64').toString('utf8');
  } catch {
    return { kind: 'challenge' };
  }
  const i = decoded.indexOf(':');
  if (i <= 0) return { kind: 'challenge' };
  const user = decoded.slice(0, i);
  const expected = users.get(user);
  return expected !== undefined && same(decoded.slice(i + 1), expected) ? { kind: 'allow', user } : { kind: 'challenge' };
}

/** Request header carrying the authenticated user from the proxy to route handlers. */
export const USER_HEADER = 'x-cda-user';
