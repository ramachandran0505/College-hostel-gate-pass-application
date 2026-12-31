import {
  notificationsQuerySchema,
  registerDeviceSchema,
  updateSelfProfileSchema,
} from '@chgps/shared';
import { Router, type Request, type Response } from 'express';
import { requireAuth } from '../middleware/auth';
import { validateBody, validateQuery } from '../middleware/validate';
import {
  listUserNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  registerDeviceToken,
  unregisterDeviceToken,
  updateOwnProfile,
} from '../services/notification.service';

export function createMeRouter(): Router {
  const router = Router();
  router.use(requireAuth());

  router.patch(
    '/profile',
    validateBody(updateSelfProfileSchema),
    async (req: Request, res: Response) => {
      const user = await updateOwnProfile(req.auth!.userId, req.body);
      res.status(200).json({
        success: true,
        data: { user },
        meta: { requestId: req.requestId ?? 'req_unknown' },
      });
    },
  );

  router.post(
    '/devices',
    validateBody(registerDeviceSchema),
    async (req: Request, res: Response) => {
      const device = await registerDeviceToken(req.auth!.userId, req.auth!.role, req.body);
      res.status(201).json({
        success: true,
        data: { device },
        meta: { requestId: req.requestId ?? 'req_unknown' },
      });
    },
  );

  router.delete('/devices/:token', async (req: Request, res: Response) => {
    const result = await unregisterDeviceToken(
      req.auth!.userId,
      req.auth!.role,
      String(req.params.token),
    );
    res.status(200).json({
      success: true,
      data: result,
      meta: { requestId: req.requestId ?? 'req_unknown' },
    });
  });

  router.get(
    '/notifications',
    validateQuery(notificationsQuerySchema),
    async (req: Request, res: Response) => {
      const result = await listUserNotifications(
        req.auth!.userId,
        req.query as unknown as Parameters<typeof listUserNotifications>[1],
      );
      res.status(200).json({
        success: true,
        data: {
          notifications: result.items,
          unreadCount: result.unreadCount,
        },
        meta: {
          page: result.page,
          limit: result.limit,
          total: result.total,
          requestId: req.requestId ?? 'req_unknown',
        },
      });
    },
  );

  router.patch('/notifications/read-all', async (req: Request, res: Response) => {
    const result = await markAllNotificationsRead(req.auth!.userId);
    res.status(200).json({
      success: true,
      data: result,
      meta: { requestId: req.requestId ?? 'req_unknown' },
    });
  });

  router.patch('/notifications/:id/read', async (req: Request, res: Response) => {
    const notification = await markNotificationRead(req.auth!.userId, String(req.params.id));
    res.status(200).json({
      success: true,
      data: { notification },
      meta: { requestId: req.requestId ?? 'req_unknown' },
    });
  });

  return router;
}
