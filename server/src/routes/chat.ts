import { Router } from 'express';
import { z } from 'zod';
import { ChatRequestSchema, type ChatResponse } from '@cda/shared';
import { HttpError } from '../middleware/errors.js';
import type { Analyst } from '../services/analyst.js';

export function chatRouter(analyst: Analyst): Router {
  const router = Router();
  router.post('/', async (req, res) => {
    const parsed = ChatRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Invalid request body', z.flattenError(parsed.error));
    }
    const body: ChatResponse = await analyst.answer(parsed.data);
    res.json(body);
  });
  return router;
}
