import type { ErrorRequestHandler, RequestHandler } from 'express';
import type { ApiError } from '@cda/shared';

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

export const notFound: RequestHandler = (req, _res, next) => {
  next(new HttpError(404, 'NOT_FOUND', `Route ${req.method} ${req.path} not found`));
};

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof HttpError) {
    const body: ApiError = { error: { code: err.code, message: err.message } };
    if (err.details !== undefined) body.error.details = err.details;
    res.status(err.status).json(body);
    return;
  }
  // body-parser errors (malformed JSON, payload too large) carry a status
  const status = typeof err?.status === 'number' && err.status < 500 ? err.status : 500;
  if (status === 500) console.error(err);
  const body: ApiError = {
    error: {
      code: status === 500 ? 'INTERNAL' : 'BAD_REQUEST',
      message: status === 500 ? 'Internal server error' : String(err.message),
    },
  };
  res.status(status).json(body);
};
