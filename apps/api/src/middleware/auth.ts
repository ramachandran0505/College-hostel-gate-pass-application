import { ERROR_CODES, type UserRole } from '@chgps/shared';
import type { NextFunction, Request, Response } from 'express';
import { UserModel } from '../models';
import { verifyAccessToken } from '../utils/jwt';
import { AppError } from './errorHandler';

export interface AuthContext {
  userId: string;
  role: UserRole;
  tokenVersion: number;
  mustChangePassword: boolean;
}

declare module 'express-serve-static-core' {
  interface Request {
    auth?: AuthContext;
  }
}

export interface RequireAuthOptions {
  allowPasswordChangeRequired?: boolean;
}

export function requireAuth(options: RequireAuthOptions = {}) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const authHeader = req.header('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Missing Bearer access token');
    }

    const token = authHeader.slice('Bearer '.length).trim();
    const payload = verifyAccessToken(token);

    const user = await UserModel.findById(payload.sub)
      .select('role status tokenVersion mustChangePassword')
      .lean();

    if (!user) {
      throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Account no longer exists');
    }

    if (user.status !== 'ACTIVE') {
      throw new AppError(403, ERROR_CODES.USER_INACTIVE, 'User account is suspended or inactive');
    }

    if (user.tokenVersion !== payload.tokenVersion || user.role !== payload.role) {
      throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Session has been revoked');
    }

    if (user.mustChangePassword && !options.allowPasswordChangeRequired) {
      throw new AppError(
        403,
        ERROR_CODES.PASSWORD_CHANGE_REQUIRED,
        'Temporary password must be changed before accessing this resource',
      );
    }

    req.auth = {
      userId: String(user._id),
      role: user.role,
      tokenVersion: user.tokenVersion,
      mustChangePassword: user.mustChangePassword,
    };
    next();
  };
}
