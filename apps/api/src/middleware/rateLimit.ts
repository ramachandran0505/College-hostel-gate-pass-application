import { ERROR_CODES } from '@chgps/shared';
import type { Request, Response } from 'express';
import { rateLimit, ipKeyGenerator } from 'express-rate-limit';
import { env } from '../config/env';

function rateLimitResponseHandler(req: Request, res: Response): void {
  res.status(429).json({
    success: false,
    error: {
      code: ERROR_CODES.RATE_LIMITED,
      message: 'Too many authentication attempts. Please try again later.',
      details: [],
    },
    meta: {
      requestId: req.requestId ?? 'req_unknown',
    },
  });
}

export function createLoginRateLimiter(options?: { max?: number; windowMs?: number }) {
  return rateLimit({
    windowMs: options?.windowMs ?? env.LOGIN_RATE_LIMIT_WINDOW_MS,
    max: options?.max ?? env.LOGIN_RATE_LIMIT_MAX,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req: Request) => {
      const ip = ipKeyGenerator(req.ip ?? '127.0.0.1');
      const rawIdentifier =
        typeof (req.body as Record<string, unknown> | undefined)?.identifier === 'string'
          ? String((req.body as Record<string, unknown>).identifier)
              .trim()
              .toLowerCase()
          : '';
      return rawIdentifier ? `${ip}:${rawIdentifier}` : ip;
    },
    handler: rateLimitResponseHandler,
  });
}

export const refreshRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitResponseHandler,
});

export const scanRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitResponseHandler,
});
