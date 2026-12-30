import { changePasswordSchema, loginSchema, logoutSchema, refreshSchema } from '@chgps/shared';
import { Router, type Request, type Response } from 'express';
import { requireAuth } from '../middleware/auth';
import { createLoginRateLimiter, refreshRateLimiter } from '../middleware/rateLimit';
import { validateBody } from '../middleware/validate';
import {
  changePassword,
  getCurrentUserProfile,
  loginUser,
  logoutAllSessions,
  logoutSession,
  refreshAuthSession,
} from '../services/auth.service';

export interface AuthRouterOptions {
  loginRateLimitMax?: number;
  loginRateLimitWindowMs?: number;
}

export function createAuthRouter(options: AuthRouterOptions = {}): Router {
  const router = Router();
  const loginLimiter = createLoginRateLimiter({
    max: options.loginRateLimitMax,
    windowMs: options.loginRateLimitWindowMs,
  });

  router.post(
    '/login',
    loginLimiter,
    validateBody(loginSchema),
    async (req: Request, res: Response) => {
      const result = await loginUser(req.body, {
        ipAddress: req.ip ?? null,
        userAgent: req.header('User-Agent') ?? null,
      });
      res.status(200).json({
        success: true,
        data: result,
        meta: { requestId: req.requestId ?? 'req_unknown' },
      });
    },
  );

  router.post(
    '/refresh',
    refreshRateLimiter,
    validateBody(refreshSchema),
    async (req: Request, res: Response) => {
      const result = await refreshAuthSession(req.body, {
        ipAddress: req.ip ?? null,
        userAgent: req.header('User-Agent') ?? null,
      });
      res.status(200).json({
        success: true,
        data: result,
        meta: { requestId: req.requestId ?? 'req_unknown' },
      });
    },
  );

  router.post(
    '/logout',
    requireAuth({ allowPasswordChangeRequired: true }),
    validateBody(logoutSchema),
    async (req: Request, res: Response) => {
      await logoutSession(
        {
          userId: req.auth!.userId,
          role: req.auth!.role,
          refreshToken: req.body.refreshToken,
        },
        {
          ipAddress: req.ip ?? null,
          userAgent: req.header('User-Agent') ?? null,
        },
      );
      res.status(200).json({
        success: true,
        data: { loggedOut: true },
        meta: { requestId: req.requestId ?? 'req_unknown' },
      });
    },
  );

  router.post(
    '/logout-all',
    requireAuth({ allowPasswordChangeRequired: true }),
    async (req: Request, res: Response) => {
      await logoutAllSessions(
        {
          userId: req.auth!.userId,
          role: req.auth!.role,
        },
        {
          ipAddress: req.ip ?? null,
          userAgent: req.header('User-Agent') ?? null,
        },
      );
      res.status(200).json({
        success: true,
        data: { loggedOutAll: true },
        meta: { requestId: req.requestId ?? 'req_unknown' },
      });
    },
  );

  router.post(
    '/change-password',
    requireAuth({ allowPasswordChangeRequired: true }),
    validateBody(changePasswordSchema),
    async (req: Request, res: Response) => {
      const result = await changePassword(
        {
          userId: req.auth!.userId,
          currentPassword: req.body.currentPassword,
          newPassword: req.body.newPassword,
          deviceId: req.header('X-Device-Id') ?? undefined,
        },
        {
          ipAddress: req.ip ?? null,
          userAgent: req.header('User-Agent') ?? null,
        },
      );
      res.status(200).json({
        success: true,
        data: result,
        meta: { requestId: req.requestId ?? 'req_unknown' },
      });
    },
  );

  router.get(
    '/me',
    requireAuth({ allowPasswordChangeRequired: true }),
    async (req: Request, res: Response) => {
      const user = await getCurrentUserProfile(req.auth!.userId);
      res.status(200).json({
        success: true,
        data: { user },
        meta: { requestId: req.requestId ?? 'req_unknown' },
      });
    },
  );

  return router;
}
