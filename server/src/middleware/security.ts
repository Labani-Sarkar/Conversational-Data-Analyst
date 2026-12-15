import { timingSafeEqual } from 'node:crypto';
import type { RequestHandler } from 'express';
import { HttpError } from './errors.js';

/** Header the Next.js server uses to tell the API who the signed-in user is. Trusted only after the service token check. */
export const CLIENT_ID_HEADER = 'x-client-id';

const sameSecret = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/**
 * Service-to-service auth: only the Next.js server (which holds the token) may call data
 * routes. Without a configured token (development only; config enforces this) it is a no-op.
 */
export function requireServiceToken(token: string | undefined): RequestHandler {
  return (req, _res, next) => {
    if (!token) return next();
    const header = req.get('authorization') ?? '';
    const presented = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!presented || !sameSecret(presented, token)) {
      return next(new HttpError(401, 'UNAUTHORIZED', 'Authentication required.'));
    }
    next();
  };
}

export interface RateLimitOptions {
  /** Requests allowed per client per window; 0 disables the limit. */
  limit: number;
  windowMs?: number;
  now?: () => number;
}

/** Fixed-window, in-memory limit per client (the signed-in user forwarded by Next.js, else the peer IP). */
export function rateLimit({ limit, windowMs = 60_000, now = Date.now }: RateLimitOptions): RequestHandler {
  const windows = new Map<string, { start: number; count: number }>();
  return (req, res, next) => {
    if (limit <= 0) return next();
    const t = now();
    if (windows.size > 10_000) for (const [k, w] of windows) if (t - w.start >= windowMs) windows.delete(k);
    const key = req.get(CLIENT_ID_HEADER) || req.ip || 'unknown';
    const current = windows.get(key);
    const w = current && t - current.start < windowMs ? current : { start: t, count: 0 };
    w.count += 1;
    windows.set(key, w);
    res.setHeader('RateLimit-Limit', String(limit));
    res.setHeader('RateLimit-Remaining', String(Math.max(0, limit - w.count)));
    if (w.count > limit) {
      res.setHeader('Retry-After', String(Math.ceil((w.start + windowMs - t) / 1000)));
      return next(new HttpError(429, 'RATE_LIMITED', 'Too many requests. Please wait a moment and try again.'));
    }
    next();
  };
}
