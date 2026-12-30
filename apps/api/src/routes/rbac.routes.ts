import { gateIdSchema } from '@chgps/shared';
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth';
import {
  requireCampusGateAuthorization,
  requireHostelScope,
  requireRole,
  requireSelfOrAdmin,
} from '../middleware/rbac';
import { validateBody } from '../middleware/validate';

const guardGateCheckSchema = z
  .object({
    gateId: gateIdSchema,
  })
  .strict();

export function createRbacRouter(): Router {
  const router = Router();

  router.get('/admin-only', requireAuth(), requireRole('ADMIN'), (req: Request, res: Response) => {
    res.status(200).json({
      success: true,
      data: { authorized: true, role: req.auth!.role },
      meta: { requestId: req.requestId ?? 'req_unknown' },
    });
  });

  router.get(
    '/students/:studentId/scope',
    requireAuth(),
    requireRole('ADMIN', 'STUDENT'),
    requireSelfOrAdmin((req) => String(req.params.studentId)),
    (req: Request, res: Response) => {
      res.status(200).json({
        success: true,
        data: { authorized: true, studentId: req.params.studentId },
        meta: { requestId: req.requestId ?? 'req_unknown' },
      });
    },
  );

  router.get(
    '/hostels/:hostelId/warden-scope',
    requireAuth(),
    requireRole('ADMIN', 'WARDEN'),
    requireHostelScope((req) => String(req.params.hostelId)),
    (req: Request, res: Response) => {
      res.status(200).json({
        success: true,
        data: { authorized: true, hostelId: req.params.hostelId },
        meta: { requestId: req.requestId ?? 'req_unknown' },
      });
    },
  );

  router.post(
    '/guard/gate-context',
    requireAuth(),
    validateBody(guardGateCheckSchema),
    requireCampusGateAuthorization((req) => (req.body as { gateId?: unknown }).gateId),
    (req: Request, res: Response) => {
      res.status(200).json({
        success: true,
        data: {
          authorized: true,
          role: req.auth!.role,
          gateId: (req.body as { gateId: string }).gateId,
          scope: 'CAMPUS_WIDE',
        },
        meta: { requestId: req.requestId ?? 'req_unknown' },
      });
    },
  );

  return router;
}
