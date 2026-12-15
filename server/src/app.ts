import express, { type Express } from 'express';
import type { Db } from './db/client.js';
import { errorHandler, notFound } from './middleware/errors.js';
import { rateLimit, requireServiceToken } from './middleware/security.js';
import { chatRouter } from './routes/chat.js';
import type { AnalyticsService } from './analytics/index.js';
import { analyticsRouter } from './routes/analytics.js';
import { healthRouter } from './routes/health.js';
import { intentRouter } from './routes/intent.js';
import type { IntentEngine } from './semantic/index.js';
import type { Analyst } from './services/analyst.js';

export interface AppDeps {
  db: Db;
  analyst: Analyst;
  intents: IntentEngine;
  analytics: AnalyticsService;
  security?: {
    /** Bearer token the Next.js server must present on data routes (required in production). */
    apiToken?: string | undefined;
    /** Per-client requests per minute on routes that run queries or LLM calls; 0 disables. */
    rateLimitPerMinute?: number;
  };
}

export function createApp({ db, analyst, intents, analytics, security = {} }: AppDeps): Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '16kb' }));

  app.use('/api/health', healthRouter(db));
  // Every data route: service token first (so the forwarded client id can be trusted), then the rate limit.
  const guard = [requireServiceToken(security.apiToken), rateLimit({ limit: security.rateLimitPerMinute ?? 0 })];
  app.use('/api/chat', guard, chatRouter(analyst));
  app.use('/api/intent', guard, intentRouter(intents));
  app.use('/api/analytics', guard, analyticsRouter(analytics));

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
