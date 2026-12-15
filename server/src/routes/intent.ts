import { Router } from 'express';
import { z } from 'zod';
import { ChatRequestSchema, type IntentResponse } from '@cda/shared';
import { HttpError } from '../middleware/errors.js';
import { describeIntent, IntentProviderError, type IntentEngine } from '../semantic/index.js';

/** Debug/inspection endpoint: returns the structured intent for a question (no data access). */
export function intentRouter(engine: IntentEngine): Router {
  const router = Router();
  router.post('/', async (req, res) => {
    const parsed = ChatRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Invalid request body', z.flattenError(parsed.error));
    }
    try {
      const { result, provider } = await engine.parseWithSource(parsed.data.question);
      const body: IntentResponse = {
        provider,
        result,
        interpretation: result.kind === 'query' ? describeIntent(result.intent, engine.context) : null,
      };
      res.json(body);
    } catch (err) {
      if (err instanceof IntentProviderError) throw new HttpError(502, 'INTENT_PROVIDER_ERROR', err.message);
      throw err;
    }
  });
  return router;
}
