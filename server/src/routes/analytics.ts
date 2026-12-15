import { Router } from 'express';
import { z } from 'zod';
import { AnalyticsRequestSchema, type AnalyticsResponse } from '@cda/shared';
import { AnalyticsQueryError, type AnalyticsService } from '../analytics/index.js';
import { HttpError } from '../middleware/errors.js';
import { IntentProviderError } from '../semantic/index.js';

/**
 * POST /api/analytics/query: answered, clarification and unsupported are all valid
 * outcomes (200). Failures map to typed errors without leaking SQL or internals.
 */
export function analyticsRouter(service: AnalyticsService): Router {
  const router = Router();
  router.post('/query', async (req, res) => {
    const parsed = AnalyticsRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Invalid request body', z.flattenError(parsed.error));
    }
    let body: AnalyticsResponse;
    try {
      body = await service.query(parsed.data.question);
    } catch (err) {
      if (err instanceof IntentProviderError) {
        console.error('[analytics] intent provider error:', err.message, err.details);
        throw new HttpError(502, 'INTENT_PROVIDER_ERROR', 'The question could not be interpreted right now. Please try again.');
      }
      if (err instanceof AnalyticsQueryError) {
        console.error('[analytics] query failed:', err.message);
        throw new HttpError(500, 'QUERY_FAILED', 'The analytics query could not be executed.');
      }
      throw err;
    }
    res.json(body);
  });
  return router;
}
