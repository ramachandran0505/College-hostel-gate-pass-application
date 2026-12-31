import {
  adminAllocationsQuerySchema,
  adminHostelQuerySchema,
  adminReportsQuerySchema,
  adminUsersQuerySchema,
  allocateStudentSchema,
  assignWardenSchema,
  auditLogsQuerySchema,
  createBlockSchema,
  createHostelSchema,
  createRoomSchema,
  createUserSchema,
  gatePassRuleSchema,
  reassignStudentSchema,
  updateBlockSchema,
  updateHostelSchema,
  updateRoomSchema,
  updateUserSchema,
} from '@chgps/shared';
import { Router, type Request, type Response } from 'express';
import { requireAuth } from '../middleware/auth';
import { requireRole } from '../middleware/rbac';
import { validateBody, validateQuery } from '../middleware/validate';
import {
  createBlock,
  createHostel,
  createRoom,
  createUserByAdmin,
  getAdminReportSummary,
  getGatePassRule,
  listAllocationsByAdmin,
  listBlocksByHostel,
  listHostels,
  listRoomsByBlock,
  listUsersByAdmin,
  listWardenAssignments,
  queryAuditLogs,
  updateBlock,
  updateHostel,
  updateRoom,
  updateUserByAdmin,
  upsertGatePassRule,
} from '../services/admin.service';
import {
  allocateStudent,
  assignWardenToHostel,
  reassignStudent,
  releaseStudentAllocation,
  unassignWardenFromHostel,
} from '../services/allocation.service';

function metaFromReq(req: Request) {
  return {
    ipAddress: req.ip ?? null,
    userAgent: req.header('User-Agent') ?? null,
  };
}

export function createAdminRouter(): Router {
  const router = Router();
  router.use(requireAuth(), requireRole('ADMIN'));

  router.post('/hostels', validateBody(createHostelSchema), async (req: Request, res: Response) => {
    const hostel = await createHostel(req.body, req.auth!.userId, metaFromReq(req));
    res.status(201).json({
      success: true,
      data: { hostel },
      meta: { requestId: req.requestId ?? 'req_unknown' },
    });
  });

  router.get('/hostels', async (req: Request, res: Response) => {
    const hostels = await listHostels();
    res.status(200).json({
      success: true,
      data: { hostels },
      meta: { requestId: req.requestId ?? 'req_unknown' },
    });
  });

  router.patch(
    '/hostels/:id',
    validateBody(updateHostelSchema),
    async (req: Request, res: Response) => {
      const hostel = await updateHostel(
        String(req.params.id),
        req.body,
        req.auth!.userId,
        metaFromReq(req),
      );
      res.status(200).json({
        success: true,
        data: { hostel },
        meta: { requestId: req.requestId ?? 'req_unknown' },
      });
    },
  );

  router.post(
    '/hostels/:hostelId/blocks',
    validateBody(createBlockSchema),
    async (req: Request, res: Response) => {
      const block = await createBlock(
        String(req.params.hostelId),
        req.body,
        req.auth!.userId,
        metaFromReq(req),
      );
      res.status(201).json({
        success: true,
        data: { block },
        meta: { requestId: req.requestId ?? 'req_unknown' },
      });
    },
  );

  router.get('/hostels/:hostelId/blocks', async (req: Request, res: Response) => {
    const blocks = await listBlocksByHostel(String(req.params.hostelId));
    res.status(200).json({
      success: true,
      data: { blocks },
      meta: { requestId: req.requestId ?? 'req_unknown' },
    });
  });

  router.patch(
    '/blocks/:id',
    validateBody(updateBlockSchema),
    async (req: Request, res: Response) => {
      const block = await updateBlock(
        String(req.params.id),
        req.body,
        req.auth!.userId,
        metaFromReq(req),
      );
      res.status(200).json({
        success: true,
        data: { block },
        meta: { requestId: req.requestId ?? 'req_unknown' },
      });
    },
  );

  router.post(
    '/blocks/:blockId/rooms',
    validateBody(createRoomSchema),
    async (req: Request, res: Response) => {
      const room = await createRoom(
        String(req.params.blockId),
        req.body,
        req.auth!.userId,
        metaFromReq(req),
      );
      res.status(201).json({
        success: true,
        data: { room },
        meta: { requestId: req.requestId ?? 'req_unknown' },
      });
    },
  );

  router.get('/blocks/:blockId/rooms', async (req: Request, res: Response) => {
    const rooms = await listRoomsByBlock(String(req.params.blockId));
    res.status(200).json({
      success: true,
      data: { rooms },
      meta: { requestId: req.requestId ?? 'req_unknown' },
    });
  });

  router.patch(
    '/rooms/:id',
    validateBody(updateRoomSchema),
    async (req: Request, res: Response) => {
      const room = await updateRoom(
        String(req.params.id),
        req.body,
        req.auth!.userId,
        metaFromReq(req),
      );
      res.status(200).json({
        success: true,
        data: { room },
        meta: { requestId: req.requestId ?? 'req_unknown' },
      });
    },
  );

  router.post('/users', validateBody(createUserSchema), async (req: Request, res: Response) => {
    const user = await createUserByAdmin(req.body, req.auth!.userId, metaFromReq(req));
    res.status(201).json({
      success: true,
      data: { user },
      meta: { requestId: req.requestId ?? 'req_unknown' },
    });
  });

  router.get(
    '/users',
    validateQuery(adminUsersQuerySchema),
    async (req: Request, res: Response) => {
      const result = await listUsersByAdmin(
        req.query as unknown as Parameters<typeof listUsersByAdmin>[0],
      );
      res.status(200).json({
        success: true,
        data: { users: result.items },
        meta: {
          page: result.page,
          limit: result.limit,
          total: result.total,
          requestId: req.requestId ?? 'req_unknown',
        },
      });
    },
  );

  router.patch(
    '/users/:id',
    validateBody(updateUserSchema),
    async (req: Request, res: Response) => {
      const user = await updateUserByAdmin(
        String(req.params.id),
        req.body,
        req.auth!.userId,
        metaFromReq(req),
      );
      res.status(200).json({
        success: true,
        data: { user },
        meta: { requestId: req.requestId ?? 'req_unknown' },
      });
    },
  );

  router.get(
    '/allocations',
    validateQuery(adminAllocationsQuerySchema),
    async (req: Request, res: Response) => {
      const result = await listAllocationsByAdmin(
        req.query as unknown as Parameters<typeof listAllocationsByAdmin>[0],
      );
      res.status(200).json({
        success: true,
        data: { allocations: result.items },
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
    '/allocations',
    validateBody(allocateStudentSchema),
    async (req: Request, res: Response) => {
      const allocation = await allocateStudent({
        ...req.body,
        actorId: req.auth!.userId,
        actorRole: req.auth!.role,
        requireReplicaSet: true,
      });
      res.status(201).json({
        success: true,
        data: { allocation },
        meta: { requestId: req.requestId ?? 'req_unknown' },
      });
    },
  );

  router.post(
    '/allocations/reassign',
    validateBody(reassignStudentSchema),
    async (req: Request, res: Response) => {
      const allocation = await reassignStudent({
        ...req.body,
        actorId: req.auth!.userId,
        actorRole: req.auth!.role,
        requireReplicaSet: true,
      });
      res.status(200).json({
        success: true,
        data: { allocation },
        meta: { requestId: req.requestId ?? 'req_unknown' },
      });
    },
  );

  router.post('/allocations/:id/release', async (req: Request, res: Response) => {
    const allocation = await releaseStudentAllocation({
      allocationId: String(req.params.id),
      actorId: req.auth!.userId,
      actorRole: req.auth!.role,
      requireReplicaSet: true,
    });
    res.status(200).json({
      success: true,
      data: { allocation },
      meta: { requestId: req.requestId ?? 'req_unknown' },
    });
  });

  router.get(
    '/warden-assignments',
    validateQuery(adminHostelQuerySchema),
    async (req: Request, res: Response) => {
      const assignments = await listWardenAssignments(
        (req.query as { hostelId?: string }).hostelId,
      );
      res.status(200).json({
        success: true,
        data: { assignments },
        meta: { requestId: req.requestId ?? 'req_unknown' },
      });
    },
  );

  router.post(
    '/warden-assignments',
    validateBody(assignWardenSchema),
    async (req: Request, res: Response) => {
      const assignment = await assignWardenToHostel({
        ...req.body,
        actorId: req.auth!.userId,
        actorRole: req.auth!.role,
        requireReplicaSet: true,
      });
      res.status(201).json({
        success: true,
        data: { assignment },
        meta: { requestId: req.requestId ?? 'req_unknown' },
      });
    },
  );

  router.delete('/warden-assignments/:id', async (req: Request, res: Response) => {
    const assignment = await unassignWardenFromHostel({
      assignmentId: String(req.params.id),
      actorId: req.auth!.userId,
      actorRole: req.auth!.role,
      requireReplicaSet: true,
    });
    res.status(200).json({
      success: true,
      data: { assignment },
      meta: { requestId: req.requestId ?? 'req_unknown' },
    });
  });

  router.get(
    '/rules',
    validateQuery(adminHostelQuerySchema),
    async (req: Request, res: Response) => {
      const rule = await getGatePassRule((req.query as { hostelId?: string }).hostelId);
      res.status(200).json({
        success: true,
        data: { rule },
        meta: { requestId: req.requestId ?? 'req_unknown' },
      });
    },
  );

  router.put('/rules', validateBody(gatePassRuleSchema), async (req: Request, res: Response) => {
    const rule = await upsertGatePassRule(req.body, req.auth!.userId, metaFromReq(req));
    res.status(200).json({
      success: true,
      data: { rule },
      meta: { requestId: req.requestId ?? 'req_unknown' },
    });
  });

  router.get(
    '/reports/summary',
    validateQuery(adminReportsQuerySchema),
    async (req: Request, res: Response) => {
      const summary = await getAdminReportSummary(
        req.query as unknown as Parameters<typeof getAdminReportSummary>[0],
      );
      res.status(200).json({
        success: true,
        data: { summary },
        meta: { requestId: req.requestId ?? 'req_unknown' },
      });
    },
  );

  router.get(
    '/audit-logs',
    validateQuery(auditLogsQuerySchema),
    async (req: Request, res: Response) => {
      const result = await queryAuditLogs(
        req.query as unknown as Parameters<typeof queryAuditLogs>[0],
      );
      res.status(200).json({
        success: true,
        data: { auditLogs: result.items },
        meta: {
          page: result.page,
          limit: result.limit,
          total: result.total,
          requestId: req.requestId ?? 'req_unknown',
        },
      });
    },
  );

  return router;
}
