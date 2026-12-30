import { ERROR_CODES, type ApiErrorResponse, type ErrorCode } from '@chgps/shared';
import type { NextFunction, Request, Response } from 'express';
import mongoose from 'mongoose';
import { ZodError } from 'zod';

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: ErrorCode;
  public readonly details: Array<{ field?: string; message: string }>;

  constructor(
    statusCode: number,
    code: ErrorCode,
    message: string,
    details: Array<{ field?: string; message: string }> = [],
  ) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function notFoundHandler(req: Request, _res: Response, next: NextFunction): void {
  next(
    new AppError(404, ERROR_CODES.NOT_FOUND, `Route not found: ${req.method} ${req.originalUrl}`),
  );
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  const requestId = req.requestId ?? 'req_unknown';

  if (err instanceof AppError) {
    const body: ApiErrorResponse = {
      success: false,
      error: {
        code: err.code,
        message: err.message,
        details: err.details,
      },
      meta: { requestId },
    };
    res.status(err.statusCode).json(body);
    return;
  }

  if (err instanceof ZodError) {
    const body: ApiErrorResponse = {
      success: false,
      error: {
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'Request validation failed',
        details: err.issues.map((issue) => ({
          field: issue.path.join('.'),
          message: issue.message,
        })),
      },
      meta: { requestId },
    };
    res.status(422).json(body);
    return;
  }

  if (err instanceof mongoose.Error.CastError) {
    const body: ApiErrorResponse = {
      success: false,
      error: {
        code: ERROR_CODES.INVALID_OBJECT_ID,
        message: `Invalid identifier for field ${err.path}`,
        details: [{ field: err.path, message: 'Invalid ObjectId format' }],
      },
      meta: { requestId },
    };
    res.status(400).json(body);
    return;
  }

  if (err instanceof mongoose.Error.ValidationError) {
    const body: ApiErrorResponse = {
      success: false,
      error: {
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'Database schema validation failed',
        details: Object.values(err.errors).map((e) => ({
          field: e.path,
          message: e.message,
        })),
      },
      meta: { requestId },
    };
    res.status(422).json(body);
    return;
  }

  if (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: number }).code === 11000
  ) {
    const body: ApiErrorResponse = {
      success: false,
      error: {
        code: ERROR_CODES.DUPLICATE_RESOURCE,
        message: 'Resource with the same unique identifier already exists',
        details: [],
      },
      meta: { requestId },
    };
    res.status(409).json(body);
    return;
  }

  const body: ApiErrorResponse = {
    success: false,
    error: {
      code: ERROR_CODES.INTERNAL_ERROR,
      message: 'An unexpected internal error occurred',
      details: [],
    },
    meta: { requestId },
  };
  res.status(500).json(body);
}
