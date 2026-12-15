import express, { type Express } from 'express';
import type { Db } from './db/client.js';
import { errorHandler, notFound } from './middleware/errors.js';
import { chatRouter } from './routes/chat.js';
import { healthRouter } from './routes/health.js';
import { intentRouter } from './routes/intent.js';
import type { IntentEngine } from './semantic/index.js';
import type { Analyst } from './services/analyst.js';

export interface AppDeps {
  db: Db;
  analyst: Analyst;
  intents: IntentEngine;
}

export function createApp({ db, analyst, intents }: AppDeps): Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '16kb' }));

  app.use('/api/health', healthRouter(db));
  app.use('/api/chat', chatRouter(analyst));
  app.use('/api/intent', intentRouter(intents));

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
