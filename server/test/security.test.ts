import express from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { errorHandler } from '../src/middleware/errors.js';
import { CLIENT_ID_HEADER, rateLimit } from '../src/middleware/security.js';
import { createStubAnalyst } from '../src/services/analyst.js';
import { createTestContext, type TestContext } from './helpers.js';

const TOKEN = 't'.repeat(40);
let ctx: TestContext;
let app: ReturnType<typeof createApp>;
beforeAll(() => {
  ctx = createTestContext();
  app = createApp({
    db: ctx.db, analyst: createStubAnalyst(ctx.db), intents: ctx.engine, analytics: ctx.analytics,
    security: { apiToken: TOKEN, rateLimitPerMinute: 3 },
  });
});
afterAll(() => ctx.cleanup());

const ask = (headers: Record<string, string> = {}) =>
  request(app).post('/api/analytics/query').set(headers).send({ question: 'approval rate by segment' });

describe('service token on data routes', () => {
  it.each([
    ['no header', {}],
    ['wrong token', { authorization: `Bearer ${'x'.repeat(40)}` }],
    ['token without Bearer scheme', { authorization: TOKEN }],
    ['prefix of the token', { authorization: `Bearer ${TOKEN.slice(0, 20)}` }],
  ])('401 with %s, and no data in the body', async (_label, headers) => {
    const res = await ask({ ...headers, [CLIENT_ID_HEADER]: `unauth-${_label}` });
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: { code: 'UNAUTHORIZED', message: 'Authentication required.' } });
  });

  it('guards every data route, not just analytics', async () => {
    for (const path of ['/api/intent', '/api/chat']) {
      expect((await request(app).post(path).send({ question: 'q' })).status).toBe(401);
    }
  });

  it('answers with the right token', async () => {
    const res = await ask({ authorization: `Bearer ${TOKEN}`, [CLIENT_ID_HEADER]: 'alice' });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('answered');
  });

  it('leaves the health check open for orchestrators', async () => {
    expect((await request(app).get('/api/health')).status).toBe(200);
  });
});

describe('rate limiting', () => {
  it('limits each client separately and says when to retry', async () => {
    const as = (user: string) => ask({ authorization: `Bearer ${TOKEN}`, [CLIENT_ID_HEADER]: user });
    for (let i = 0; i < 3; i++) expect((await as('bob')).status).toBe(200);
    const limited = await as('bob');
    expect(limited.status).toBe(429);
    expect(limited.body.error.code).toBe('RATE_LIMITED');
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
    expect((await as('carol')).status).toBe(200);
  });

  it('opens a new window after it expires', async () => {
    let t = 0;
    const limited = express().use(rateLimit({ limit: 1, windowMs: 1000, now: () => t })).get('/', (_req, res) => res.send('ok')).use(errorHandler);
    expect((await request(limited).get('/')).status).toBe(200);
    expect((await request(limited).get('/')).status).toBe(429);
    t = 1000;
    expect((await request(limited).get('/')).status).toBe(200);
  });

  it("is skipped for rejected callers, so unauthenticated traffic cannot exhaust a user's quota", async () => {
    for (let i = 0; i < 5; i++) await ask({ [CLIENT_ID_HEADER]: 'dave' });
    expect((await ask({ authorization: `Bearer ${TOKEN}`, [CLIENT_ID_HEADER]: 'dave' })).status).toBe(200);
  });
});

describe('secure configuration defaults', () => {
  it('binds to loopback unless told otherwise', () => {
    expect(loadConfig({}).HOST).toBe('127.0.0.1');
    expect(loadConfig({}).RATE_LIMIT_PER_MINUTE).toBe(30);
  });

  it('refuses to start in production without a service token', () => {
    expect(() => loadConfig({ NODE_ENV: 'production' })).toThrow(/API_AUTH_TOKEN/);
    expect(() => loadConfig({ NODE_ENV: 'production', API_AUTH_TOKEN: 'short' })).toThrow(/API_AUTH_TOKEN/);
    expect(loadConfig({ NODE_ENV: 'production', API_AUTH_TOKEN: TOKEN }).API_AUTH_TOKEN).toBe(TOKEN);
  });
});
