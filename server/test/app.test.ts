import { afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { ApiErrorSchema, ChatResponseSchema, HealthResponseSchema, IntentResponseSchema } from '@cda/shared';
import { createApp } from '../src/app.js';
import { openDb } from '../src/db/client.js';
import { seedIfEmpty } from '../src/db/seed/index.js';
import { createIntentEngine, createProvider, loadSemanticContext } from '../src/semantic/index.js';
import { createStubAnalyst } from '../src/services/analyst.js';

const db = openDb(':memory:');
seedIfEmpty(db);
const intents = createIntentEngine(createProvider('mock'), loadSemanticContext(db));
const app = createApp({ db, analyst: createStubAnalyst(db), intents });
afterAll(() => db.close());

describe('server', () => {
  it('GET /api/health reports ok', async () => {
    const res = await request(app).get('/api/health').expect(200);
    expect(HealthResponseSchema.parse(res.body)).toMatchObject({ status: 'ok', db: 'up' });
  });

  it('POST /api/chat returns a contract-valid response', async () => {
    const res = await request(app).post('/api/chat').send({ question: 'monthly cash flow?' }).expect(200);
    const body = ChatResponseSchema.parse(res.body);
    expect(body.table?.rows.length).toBe(12);
  });

  it('POST /api/chat rejects an invalid body', async () => {
    const res = await request(app).post('/api/chat').send({ question: '' }).expect(400);
    expect(ApiErrorSchema.parse(res.body).error.code).toBe('VALIDATION_ERROR');
  });

  it('returns JSON 400 for malformed JSON', async () => {
    const res = await request(app)
      .post('/api/chat')
      .set('content-type', 'application/json')
      .send('{bad')
      .expect(400);
    expect(ApiErrorSchema.safeParse(res.body).success).toBe(true);
  });

  it('unknown routes return a JSON 404', async () => {
    const res = await request(app).get('/api/nope').expect(404);
    expect(ApiErrorSchema.parse(res.body).error.code).toBe('NOT_FOUND');
  });
});

describe('POST /api/intent', () => {
  it('returns a validated intent with an interpretation', async () => {
    const res = await request(app).post('/api/intent').send({ question: 'approval rate by segment' }).expect(200);
    const body = IntentResponseSchema.parse(res.body);
    expect(body.result.kind).toBe('query');
    expect(body.interpretation).toMatch(/^Approval rate by segment/);
  });
});
