import { describe, expect, it } from 'vitest';
import { authorize, parseUsers } from './auth';

const basic = (credentials: string) => `Basic ${Buffer.from(credentials).toString('base64')}`;
const users = parseUsers('alice:s3cret:with-colon, bob:hunter2,broken,:nouser,emptypass:');

describe('parseUsers', () => {
  it('reads user:password pairs, allowing colons in passwords and skipping malformed entries', () => {
    expect([...users]).toEqual([['alice', 's3cret:with-colon'], ['bob', 'hunter2']]);
  });
});

describe('authorize', () => {
  it('allows valid credentials and reports the user', () => {
    expect(authorize(basic('alice:s3cret:with-colon'), users, true)).toEqual({ kind: 'allow', user: 'alice' });
  });

  it.each([
    ['no header', null],
    ['wrong password', basic('alice:nope')],
    ['password of another user', basic('alice:hunter2')],
    ['unknown user', basic('mallory:hunter2')],
    ['password prefix', basic('bob:hunter')],
    ['non-Basic scheme', 'Bearer abc'],
    ['garbage', 'Basic !!!'],
  ])('challenges on %s', (_label, header) => {
    expect(authorize(header, users, true)).toEqual({ kind: 'challenge' });
  });

  it('fails closed in production when no users are configured', () => {
    expect(authorize(null, new Map(), true)).toEqual({ kind: 'misconfigured' });
  });

  it('is open in development only when no users are configured', () => {
    expect(authorize(null, new Map(), false)).toEqual({ kind: 'allow', user: 'anonymous' });
    expect(authorize(null, users, false)).toEqual({ kind: 'challenge' });
  });
});
