import { ERROR_CODES, gateIdSchema, type UserRole } from '@chgps/shared';
import type { NextFunction, Request, Response } from 'express';
import mongoose from 'mongoose';
import { WardenAssignmentModel } from '../models';
import { recordAuditEvent } from '../services/audit.service';
import { AppError } from './errorHandler';

function assertAuthenticated(req: Request) {
  if (!req.auth) {
    throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Authentication required');
  }
  return req.auth;
}

export function requireRole(...allowedRoles: UserRole[]) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const auth = assertAuthenticated(req);
    if (!allowedRoles.includes(auth.role)) {
      await recordAuditEvent({
        actorId: auth.userId,
        actorRole: auth.role,
        action: 'UNAUTHORIZED_SCOPE_ATTEMPT',
        entityType: 'Endpoint',
        entityId: `${req.method} ${req.baseUrl}${req.path}`,
        ipAddress: req.ip ?? null,
        userAgent: req.header('User-Agent') ?? null,
      });
      throw new AppError(403, ERROR_CODES.FORBIDDEN, 'Insufficient role permissions');
    }
    next();
  };
}

export function requireSelfOrAdmin(getTargetUserId: (req: Request) => string) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const auth = assertAuthenticated(req);
    const targetUserId = getTargetUserId(req);

    if (!mongoose.Types.ObjectId.isValid(targetUserId)) {
      throw new AppError(400, ERROR_CODES.INVALID_OBJECT_ID, 'Invalid target user identifier');
    }

    if (auth.role !== 'ADMIN' && auth.userId !== targetUserId) {
      await recordAuditEvent({
        actorId: auth.userId,
        actorRole: auth.role,
        action: 'UNAUTHORIZED_SCOPE_ATTEMPT',
        entityType: 'User',
        entityId: targetUserId,
        ipAddress: req.ip ?? null,
        userAgent: req.header('User-Agent') ?? null,
      });
      throw new AppError(403, ERROR_CODES.FORBIDDEN, 'Access denied for another user resource');
    }
    next();
  };
}

export function requireHostelScope(
  getHostelId: (req: Request) => string,
  options: { allowAdmin?: boolean } = { allowAdmin: true },
) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const auth = assertAuthenticated(req);
    const hostelId = getHostelId(req);

    if (!mongoose.Types.ObjectId.isValid(hostelId)) {
      throw new AppError(400, ERROR_CODES.INVALID_OBJECT_ID, 'Invalid hostelId');
    }

    if (auth.role === 'ADMIN' && options.allowAdmin !== false) {
      next();
      return;
    }

    if (auth.role !== 'WARDEN') {
      await recordAuditEvent({
        actorId: auth.userId,
        actorRole: auth.role,
        action: 'UNAUTHORIZED_SCOPE_ATTEMPT',
        entityType: 'Hostel',
        entityId: hostelId,
        hostelId,
        ipAddress: req.ip ?? null,
      });
      throw new AppError(403, ERROR_CODES.FORBIDDEN, 'Hostel management requires WARDEN role');
    }

    const assignment = await WardenAssignmentModel.findOne({
      wardenId: auth.userId,
      hostelId,
      isActive: true,
    }).lean();

    if (!assignment) {
      await recordAuditEvent({
        actorId: auth.userId,
        actorRole: auth.role,
        action: 'UNAUTHORIZED_SCOPE_ATTEMPT',
        entityType: 'Hostel',
        entityId: hostelId,
        hostelId,
        ipAddress: req.ip ?? null,
      });
      throw new AppError(
        403,
        ERROR_CODES.FORBIDDEN_HOSTEL_SCOPE,
        'Warden is not assigned to this hostel',
      );
    }

    next();
  };
}

/**
 * Enforces campus-wide SECURITY_GUARD role and validates explicit gateId identification.
 */
export function requireCampusGateAuthorization(
  getGateId: (req: Request) => unknown = (req) =>
    req.header('X-Gate-Id') ?? (req.body as Record<string, unknown> | undefined)?.gateId,
) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const auth = assertAuthenticated(req);
    if (auth.role !== 'SECURITY_GUARD') {
      await recordAuditEvent({
        actorId: auth.userId,
        actorRole: auth.role,
        action: 'UNAUTHORIZED_SCOPE_ATTEMPT',
        entityType: 'Gate',
        entityId: `${req.method} ${req.originalUrl}`,
        ipAddress: req.ip ?? null,
      });
      throw new AppError(403, ERROR_CODES.FORBIDDEN, 'Gate verification requires SECURITY_GUARD');
    }

    const parsed = gateIdSchema.safeParse(getGateId(req));
    if (!parsed.success) {
      throw new AppError(
        422,
        ERROR_CODES.VALIDATION_ERROR,
        'Valid gateId is required for campus-wide guard verification',
        parsed.error.issues.map((i) => ({ field: 'gateId', message: i.message })),
      );
    }
    next();
  };
}
