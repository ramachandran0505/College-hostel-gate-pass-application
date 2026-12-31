import {
  approvePassSchema,
  cancelPassSchema,
  createPassSchema,
  extendPassSchema,
  guardLookupQuerySchema,
  guardMovementsQuerySchema,
  manualVerifySchema,
  passListQuerySchema,
  rejectPassSchema,
  verifyScanSchema,
  wardenHistoryQuerySchema,
  wardenOutsideQuerySchema,
  wardenQueueQuerySchema,
} from '@chgps/shared';
import { Router, type Request, type Response } from 'express';
import { requireAuth } from '../middleware/auth';
import { scanRateLimiter } from '../middleware/rateLimit';
import { requireRole } from '../middleware/rbac';
import { validateBody, validateQuery } from '../middleware/validate';
import {
  approveGatePassByWarden,
  cancelGatePassByStudent,
  createGatePass,
  extendGatePassByWarden,
  getApplicableRuleForActor,
  getGatePassByIdForActor,
  guardLookupByInstitutionalId,
  listGuardMovements,
  listOutsidePasses,
  listStudentPasses,
  listWardenHistory,
  listWardenQueue,
  manualVerifyByGuard,
  rejectGatePassByWarden,
  verifyQrScanByGuard,
} from '../services/gatePass.service';

function metaFromReq(req: Request) {
  return {
    ipAddress: req.ip ?? null,
    userAgent: req.header('User-Agent') ?? null,
  };
}

export function createGatePassRouter(): Router {
  const router = Router();
  router.use(requireAuth());

  router.post(
    '/',
    requireRole('STUDENT'),
    validateBody(createPassSchema),
    async (req: Request, res: Response) => {
      const gatePass = await createGatePass(
        {
          studentId: req.auth!.userId,
          ...req.body,
        },
        metaFromReq(req),
      );
      res.status(201).json({
        success: true,
        data: { gatePass },
        meta: { requestId: req.requestId ?? 'req_unknown' },
      });
    },
  );

  router.get(
    '/my',
    requireRole('STUDENT'),
    validateQuery(passListQuerySchema),
    async (req: Request, res: Response) => {
      const result = await listStudentPasses(
        req.auth!.userId,
        req.query as unknown as Parameters<typeof listStudentPasses>[1],
      );
      res.status(200).json({
        success: true,
        data: { gatePasses: result.items },
        meta: {
          page: result.page,
          limit: result.limit,
          total: result.total,
          requestId: req.requestId ?? 'req_unknown',
        },
      });
    },
  );

  router.get(
    '/warden/queue',
    requireRole('WARDEN'),
    validateQuery(wardenQueueQuerySchema),
    async (req: Request, res: Response) => {
      const result = await listWardenQueue(
        req.auth!.userId,
        req.query as unknown as Parameters<typeof listWardenQueue>[1],
        metaFromReq(req),
      );
      res.status(200).json({
        success: true,
        data: { gatePasses: result.items },
        meta: {
          page: result.page,
          limit: result.limit,
          total: result.total,
          requestId: req.requestId ?? 'req_unknown',
        },
      });
    },
  );

  router.get(
    '/rules',
    requireRole('STUDENT', 'WARDEN', 'ADMIN'),
    async (req: Request, res: Response) => {
      const rule = await getApplicableRuleForActor({
        userId: req.auth!.userId,
        role: req.auth!.role,
      });
      res.status(200).json({
        success: true,
        data: { rule },
        meta: { requestId: req.requestId ?? 'req_unknown' },
      });
    },
  );

  router.get(
    '/warden/history',
    requireRole('WARDEN', 'ADMIN'),
    validateQuery(wardenHistoryQuerySchema),
    async (req: Request, res: Response) => {
      const result = await listWardenHistory(
        { userId: req.auth!.userId, role: req.auth!.role },
        req.query as unknown as Parameters<typeof listWardenHistory>[1],
        metaFromReq(req),
      );
      res.status(200).json({
        success: true,
        data: { gatePasses: result.items },
        meta: {
          page: result.page,
          limit: result.limit,
          total: result.total,
          requestId: req.requestId ?? 'req_unknown',
        },
      });
    },
  );

  router.get(
    '/warden/outside',
    requireRole('WARDEN', 'ADMIN'),
    validateQuery(wardenOutsideQuerySchema),
    async (req: Request, res: Response) => {
      const result = await listOutsidePasses(
        { userId: req.auth!.userId, role: req.auth!.role },
        req.query as unknown as Parameters<typeof listOutsidePasses>[1],
        metaFromReq(req),
      );
      res.status(200).json({
        success: true,
        data: { gatePasses: result.items },
        meta: {
          page: result.page,
          limit: result.limit,
          total: result.total,
          requestId: req.requestId ?? 'req_unknown',
        },
      });
    },
  );

  router.post(
    '/verify-scan',
    requireRole('SECURITY_GUARD'),
    scanRateLimiter,
    validateBody(verifyScanSchema),
    async (req: Request, res: Response) => {
      const verdict = await verifyQrScanByGuard(
        {
          ...req.body,
          guardId: req.auth!.userId,
        },
        metaFromReq(req),
      );
      res.status(200).json({
        success: true,
        data: verdict,
        meta: { requestId: req.requestId ?? 'req_unknown' },
      });
    },
  );

  router.get(
    '/guard/lookup',
    requireRole('SECURITY_GUARD'),
    validateQuery(guardLookupQuerySchema),
    async (req: Request, res: Response) => {
      const result = await guardLookupByInstitutionalId(
        (req.query as { institutionalId: string }).institutionalId,
      );
      res.status(200).json({
        success: true,
        data: result,
        meta: { requestId: req.requestId ?? 'req_unknown' },
      });
    },
  );

  router.get(
    '/guard/movements',
    requireRole('SECURITY_GUARD'),
    validateQuery(guardMovementsQuerySchema),
    async (req: Request, res: Response) => {
      const result = await listGuardMovements(
        req.query as unknown as Parameters<typeof listGuardMovements>[0],
      );
      res.status(200).json({
        success: true,
        data: {
          movements: result.items,
          outsideCount: result.outsideCount,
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

  router.get('/:id', async (req: Request, res: Response) => {
    const gatePass = await getGatePassByIdForActor(
      String(req.params.id),
      { userId: req.auth!.userId, role: req.auth!.role },
      metaFromReq(req),
    );
    res.status(200).json({
      success: true,
      data: { gatePass },
      meta: { requestId: req.requestId ?? 'req_unknown' },
    });
  });

  router.post(
    '/:id/cancel',
    requireRole('STUDENT'),
    validateBody(cancelPassSchema),
    async (req: Request, res: Response) => {
      const gatePass = await cancelGatePassByStudent(
        String(req.params.id),
        req.auth!.userId,
        req.body.cancellationNote,
        metaFromReq(req),
      );
      res.status(200).json({
        success: true,
        data: { gatePass },
        meta: { requestId: req.requestId ?? 'req_unknown' },
      });
    },
  );

  router.post(
    '/:id/approve',
    requireRole('WARDEN'),
    validateBody(approvePassSchema),
    async (req: Request, res: Response) => {
      const gatePass = await approveGatePassByWarden(
        String(req.params.id),
        req.auth!.userId,
        req.body,
        metaFromReq(req),
      );
      res.status(200).json({
        success: true,
        data: { gatePass },
        meta: { requestId: req.requestId ?? 'req_unknown' },
      });
    },
  );

  router.post(
    '/:id/reject',
    requireRole('WARDEN'),
    validateBody(rejectPassSchema),
    async (req: Request, res: Response) => {
      const gatePass = await rejectGatePassByWarden(
        String(req.params.id),
        req.auth!.userId,
        req.body.reason,
        metaFromReq(req),
      );
      res.status(200).json({
        success: true,
        data: { gatePass },
        meta: { requestId: req.requestId ?? 'req_unknown' },
      });
    },
  );

  router.post(
    '/:id/extend',
    requireRole('WARDEN'),
    validateBody(extendPassSchema),
    async (req: Request, res: Response) => {
      const gatePass = await extendGatePassByWarden(
        String(req.params.id),
        req.auth!.userId,
        req.body,
        metaFromReq(req),
      );
      res.status(200).json({
        success: true,
        data: { gatePass },
        meta: { requestId: req.requestId ?? 'req_unknown' },
      });
    },
  );

  router.post(
    '/:id/manual-verify',
    requireRole('SECURITY_GUARD'),
    scanRateLimiter,
    validateBody(manualVerifySchema),
    async (req: Request, res: Response) => {
      const verdict = await manualVerifyByGuard(
        String(req.params.id),
        {
          ...req.body,
          guardId: req.auth!.userId,
        },
        metaFromReq(req),
      );
      res.status(200).json({
        success: true,
        data: verdict,
        meta: { requestId: req.requestId ?? 'req_unknown' },
      });
    },
  );

  return router;
}
