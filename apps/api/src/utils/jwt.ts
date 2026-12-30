import { ERROR_CODES, type UserRole } from '@chgps/shared';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { AppError } from '../middleware/errorHandler';

export interface AccessTokenPayload {
  sub: string;
  role: UserRole;
  tokenVersion: number;
  jti: string;
  iat: number;
  exp: number;
  iss: string;
  aud: string;
}

export function signAccessToken(input: {
  userId: string;
  role: UserRole;
  tokenVersion: number;
  expiresInSeconds?: number;
}): string {
  return jwt.sign(
    {
      role: input.role,
      tokenVersion: input.tokenVersion,
    },
    env.JWT_ACCESS_SECRET,
    {
      algorithm: 'HS256',
      subject: input.userId,
      issuer: env.JWT_ISSUER,
      audience: env.JWT_AUDIENCE,
      expiresIn: input.expiresInSeconds ?? env.JWT_ACCESS_TTL_SECONDS,
      jwtid: crypto.randomUUID(),
    },
  );
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  try {
    const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET, {
      algorithms: ['HS256'],
      issuer: env.JWT_ISSUER,
      audience: env.JWT_AUDIENCE,
    });

    if (typeof decoded === 'string' || !decoded.sub || typeof decoded.tokenVersion !== 'number') {
      throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Invalid access token claims');
    }

    return decoded as unknown as AccessTokenPayload;
  } catch (err: unknown) {
    if (err instanceof AppError) {
      throw err;
    }
    throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Invalid or expired access token');
  }
}

export function generateRefreshToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashRefreshToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}
