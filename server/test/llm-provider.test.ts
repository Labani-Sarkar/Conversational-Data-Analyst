import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { IntentResultSchema } from '@cda/shared';
import { createAnthropicProvider, WireIntentSchema, type MessagesParser } from '../src/semantic/providers/anthropic/anthropic-provider.js';
import { buildSystemPrompt } from '../src/semantic/providers/anthropic/vocabulary.js';
import { loadConfig } from '../src/config.js';
import { configureIntentEngine, createProvider, loadSemanticContext } from '../src/semantic/index.js';
import { createTestContext, type TestContext } from './helpers.js';

type ParseParams = Parameters<MessagesParser['parse']>[0];
type FakeResponse = { stop_reason: string; parsed_output: unknown };

/** A stand-in for client.beta.messages.parse: records requests, returns canned responses. */
function fakeMessages(respond: (params: ParseParams, signal?: AbortSignal) => Promise<FakeResponse> | FakeResponse) {
  const calls: ParseParams[] = [];
  const parse = vi.fn(async (params: ParseParams, options?: { signal?: AbortSignal }) => {
    calls.push(params);
    return respond(params, options?.signal);
  });
  return { calls, messages: { parse } as unknown as MessagesParser };
}

const winnerIntent = {
  kind: 'query',
  intent: {
    metric: 'application_count', groupBy: ['branch'], filters: [],
    timeRange: { from: '2025-10', to: '2025-12' }, sort: { by: 'metric', direction: 'desc' }, limit: 1,
  },
  assumptions: ['Last quarter is Q3 FY26 (Oct-Dec 2025).'],
};

let ctx: TestContext;
beforeAll(() => { ctx = createTestContext(); });
afterAll(() => ctx.cleanup());

describe('LLM vocabulary (the only context sent besides the question)', () => {
  it('lists registry ids, allowed values and the data window', () => {
    const prompt = buildSystemPrompt(ctx.engine.context);
    for (const id of ['approval_rate', 'average_transaction_value', 'segment', 'month', 'MUM01']) expect(prompt).toContain(id);
    expect(prompt).toContain('2025-04 to 2026-03');
  });

  it('contains no customer records and asks for no SQL', () => {
    const prompt = buildSystemPrompt(ctx.engine.context);
    const customers = ctx.db.prepare('SELECT full_name, customer_code FROM customers').all() as { full_name: string; customer_code: string }[];
    expect(customers.length).toBe(200);
    for (const c of customers) {
      expect(prompt).not.toContain(c.full_name);
      expect(prompt).not.toContain(c.customer_code);
    }
    expect(prompt).not.toMatch(/\bSELECT\b|\bFROM transactions\b/i);
  });
});

describe('Anthropic provider', () => {
  it('sends only the question and vocabulary, with structured outputs', async () => {
    const { calls, messages } = fakeMessages(() => ({ stop_reason: 'end_turn', parsed_output: winnerIntent }));
    const provider = createAnthropicProvider({ messages });
    await provider.parse('Which branch had the most applications last quarter?', ctx.engine.context);
    const params = calls[0]!;
    expect(params.messages).toEqual([{ role: 'user', content: 'Which branch had the most applications last quarter?' }]);
    expect(params.system).toEqual([expect.objectContaining({ type: 'text', text: buildSystemPrompt(ctx.engine.context) })]);
    expect(params.output_config?.format).toBeDefined();
    expect(params).not.toHaveProperty('tools');
  });

  it('wire schema output is accepted by the shared contract', () => {
    expect(IntentResultSchema.safeParse(WireIntentSchema.parse(winnerIntent)).success).toBe(true);
  });

  it('answers end to end through the API, reporting the provider', async () => {
    const { messages } = fakeMessages(() => ({ stop_reason: 'end_turn', parsed_output: winnerIntent }));
    const t = createTestContext({ provider: createAnthropicProvider({ messages }), fallback: createProvider('mock') });
    try {
      const res = await request(t.app).post('/api/analytics/query').send({ question: 'busiest branch last quarter?' });
      expect(res.body.status).toBe('answered');
      expect(res.body.meta.provider).toBe('anthropic');
      expect(res.body.rows).toEqual([expect.objectContaining({ branch: 'Mumbai Fort', application_count: 35 })]);
    } finally {
      t.cleanup();
    }
  });
});

describe('explicit mock fallback', () => {
  const question = 'Which branch had the highest loan application volume last quarter?';

  async function ask(respond: Parameters<typeof fakeMessages>[0], opts: { timeoutMs?: number; fallback?: boolean } = {}) {
    const { messages } = fakeMessages(respond);
    const t = createTestContext({
      provider: createAnthropicProvider({ messages, timeoutMs: opts.timeoutMs ?? 2000 }),
      ...(opts.fallback === false ? {} : { fallback: createProvider('mock') }),
    });
    try {
      return await request(t.app).post('/api/analytics/query').send({ question });
    } finally {
      t.cleanup();
    }
  }

  it('falls back on refusal, transport errors and missing output', async () => {
    for (const respond of [
      () => ({ stop_reason: 'refusal', parsed_output: null }),
      () => { throw new Error('ECONNRESET'); },
      () => ({ stop_reason: 'end_turn', parsed_output: null }),
      () => ({ stop_reason: 'max_tokens', parsed_output: null }),
    ]) {
      const res = await ask(respond);
      expect(res.body.status).toBe('answered');
      expect(res.body.meta.provider).toBe('mock (fallback from anthropic)');
    }
  });

  it('rejects generated SQL and other extra fields, then falls back', async () => {
    const withSql = { ...winnerIntent, sql: 'DROP TABLE customers' };
    const res = await ask(() => ({ stop_reason: 'end_turn', parsed_output: withSql }));
    expect(res.body.meta.provider).toBe('mock (fallback from anthropic)');
    const nested = { ...winnerIntent, intent: { ...winnerIntent.intent, metric: 'SUM(amount_paise)' } };
    expect((await ask(() => ({ stop_reason: 'end_turn', parsed_output: nested }))).body.meta.provider).toBe('mock (fallback from anthropic)');
  });

  it('enforces the timeout', async () => {
    const hang = (_: ParseParams, signal?: AbortSignal) =>
      new Promise<FakeResponse>((_resolve, reject) => signal?.addEventListener('abort', () => reject(signal.reason)));
    const started = Date.now();
    const res = await ask(hang, { timeoutMs: 100 });
    expect(Date.now() - started).toBeLessThan(2000);
    expect(res.body.meta.provider).toBe('mock (fallback from anthropic)');
  });

  it('without a fallback, provider failures surface as a 502 with a generic message', async () => {
    const res = await ask(() => { throw new Error('secret upstream detail'); }, { fallback: false });
    expect(res.status).toBe(502);
    expect(res.body.error.code).toBe('INTENT_PROVIDER_ERROR');
    expect(JSON.stringify(res.body)).not.toContain('secret upstream detail');
  });

  it('semantic validation still applies to LLM output (no fallback needed)', async () => {
    const unknownBranch = { ...winnerIntent, intent: { ...winnerIntent.intent, groupBy: [], filters: [{ field: 'branch', values: ['Atlantis'], exclude: false }] } };
    const res = await ask(() => ({ stop_reason: 'end_turn', parsed_output: unknownBranch }));
    expect(res.body).toMatchObject({ status: 'unsupported', meta: { provider: 'anthropic' } });
  });
});

describe('configureIntentEngine (offline by default)', () => {
  const base = { INTENT_PROVIDER: 'mock', INTENT_FALLBACK: 'mock', INTENT_TIMEOUT_MS: 8000, ANTHROPIC_MODEL: 'claude-opus-5-5' } as const;

  it('uses the mock provider by default', () => {
    expect(configureIntentEngine(base, loadSemanticContext(ctx.db)).provider).toBe('mock');
  });

  it('runs offline with a warning when the key is missing and fallback is allowed', () => {
    const warn = vi.fn();
    const engine = configureIntentEngine({ ...base, INTENT_PROVIDER: 'anthropic' }, loadSemanticContext(ctx.db), { warn });
    expect(engine.provider).toBe('mock');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('ANTHROPIC_API_KEY is not set'));
  });

  it('refuses to start without a key when fallback is disabled', () => {
    expect(() => configureIntentEngine({ ...base, INTENT_PROVIDER: 'anthropic', INTENT_FALLBACK: 'none' }, loadSemanticContext(ctx.db))).toThrow(/requires ANTHROPIC_API_KEY/);
  });

  it('treats an empty ANTHROPIC_API_KEY as unset and defaults to offline mock', () => {
    const config = loadConfig({ ANTHROPIC_API_KEY: '', INTENT_PROVIDER: 'anthropic' });
    expect(config.ANTHROPIC_API_KEY).toBeUndefined();
    expect(config.INTENT_FALLBACK).toBe('mock');
    expect(loadConfig({}).INTENT_PROVIDER).toBe('mock');
  });

  it('uses the LLM provider when a key is configured', () => {
    const engine = configureIntentEngine({ ...base, INTENT_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'test-key-not-real' }, loadSemanticContext(ctx.db));
    expect(engine.provider).toBe('anthropic');
  });
});
