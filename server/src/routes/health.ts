import { Router } from 'express';
import type { HealthResponse } from '@cda/shared';
import { isDbUp, type Db } from '../db/client.js';

export function healthRouter(db: Db): Router {
  const router = Router();
  router.get('/', (_req, res) => {
    const body: HealthResponse = {
      status: 'ok',
      db: isDbUp(db) ? 'up' : 'down',
      uptimeSeconds: Math.round(process.uptime()),
    };
    res.json(body);
  });
  return router;
}
