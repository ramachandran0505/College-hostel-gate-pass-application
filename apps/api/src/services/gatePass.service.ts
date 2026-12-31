import {
  ACTIVE_PASS_STATUSES,
  ERROR_CODES,
  getIstMinutesOfDay,
  OUTSIDE_PASS_STATUSES,
  type PassStatus,
  type PassType,
  type ScanType,
  type VerificationMethod,
  type GatePassDto,
  type GatePassGuardMaskedDto,
  type VerifyScanResponseDto,
} from '@chgps/shared';
import crypto from 'crypto';
import mongoose, { type ClientSession, Types } from 'mongoose';
import { AppError } from '../middleware/errorHandler';
import {
  BlockModel,
  GatePassModel,
  GatePassRuleModel,
  HostelModel,
  RoomModel,
  StudentAllocationModel,
  UserModel,
  WardenAssignmentModel,
  type IGatePass,
  type IUser,
} from '../models';
import { nowUtc } from '../utils/clock';
import { runInTransaction } from '../utils/dbTransaction';
import { isExitTokenExpired, signQrToken, verifyQrTokenSignature } from '../utils/qr';
import { recordAuditEvent } from './audit.service';

export interface RequestMetaContext {
  ipAddress?: string | null;
  userAgent?: string | null;
}

export type PassLifecycleEventKind =
  | 'PASS_CREATED'
  | 'PASS_APPROVED'
  | 'PASS_REJECTED'
  | 'PASS_CANCELLED'
  | 'PASS_EXPIRED'
  | 'PASS_OVERDUE'
  | 'PASS_EXTENDED'
  | 'PASS_EXITED'
  | 'PASS_RETURNED'
  | 'MANUAL_VERIFICATION';

export interface PassLifecycleEvent {
  kind: PassLifecycleEventKind;
  pass: IGatePass;
  previousStatus?: PassStatus;
  verificationMethod?: VerificationMethod;
  gateId?: string;
}

type PassEventDispatcher = (event: PassLifecycleEvent) => Promise<void>;
let passEventDispatcher: PassEventDispatcher | null = null;

export function registerPassEventDispatcher(dispatcher: PassEventDispatcher | null): void {
  passEventDispatcher = dispatcher;
}

async function dispatchPassEvent(event: PassLifecycleEvent): Promise<void> {
  if (!passEventDispatcher) return;
  try {
    await passEventDispatcher(event);
  } catch (err) {
    console.error('[chgps-pass] post-commit notification dispatch error:', err);
  }
}

function assertObjectId(id: string, label: string): Types.ObjectId {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(400, ERROR_CODES.INVALID_OBJECT_ID, `Invalid ${label} identifier`);
  }
  return new Types.ObjectId(id);
}

function parseHhmmMinutes(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(':');
  return Number(hStr) * 60 + Number(mStr);
}

export function isIstMinuteInCurfew(minute: number, startMin: number, endMin: number): boolean {
  if (startMin === endMin) {
    return false;
  }
  if (startMin > endMin) {
    // Overnight curfew window crossing midnight (e.g., 21:30 -> 05:30)
    return minute >= startMin || minute < endMin;
  }
  return minute >= startMin && minute < endMin;
}

function outingCrossesCurfewStart(
  plannedOutAt: Date,
  plannedReturnAt: Date,
  curfewStartMin: number,
  curfewEndMin: number,
): boolean {
  if (curfewStartMin === curfewEndMin) return false;
  const outMin = getIstMinutesOfDay(plannedOutAt);
  const retMin = getIstMinutesOfDay(plannedReturnAt);
  if (
    isIstMinuteInCurfew(outMin, curfewStartMin, curfewEndMin) ||
    isIstMinuteInCurfew(retMin, curfewStartMin, curfewEndMin)
  ) {
    return true;
  }
  const minutesUntilCurfewStart =
    curfewStartMin >= outMin ? curfewStartMin - outMin : 1440 - outMin + curfewStartMin;
  const durationMinutes = (plannedReturnAt.getTime() - plannedOutAt.getTime()) / 60_000;
  return durationMinutes > minutesUntilCurfewStart;
}

async function resolveEffectiveRule(hostelId: Types.ObjectId, session: ClientSession | null) {
  const specific = await GatePassRuleModel.findOne({ hostelId }).session(session).lean();
  if (specific) return specific;
  const globalRule = await GatePassRuleModel.findOne({ hostelId: null }).session(session).lean();
  if (globalRule) return globalRule;
  return {
    hostelId: null,
    curfewStartTime: '21:30',
    curfewEndTime: '05:30',
    maxOutingHours: 12,
    maxLeaveDays: 15,
    maxActivePassesPerStudent: 1,
    exitGraceMinutes: 120,
    returnGraceMinutes: 15,
    allowStudentEmergencyBypassCurfew: true,
    blackoutDates: [] as Array<{ startDate: Date; endDate: Date; reason: string }>,
  };
}

function generatePassCode(now: Date): string {
  const year = now.getUTCFullYear();
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `GP-${year}-${suffix}`;
}

function computeActiveQrTokenForStudent(pass: IGatePass): string | null {
  if (pass.qr?.revokedAt) {
    return null;
  }
  if (pass.status === 'APPROVED' && pass.qr?.exitJti && !pass.qr.exitConsumedAt) {
    return signQrToken({
      passId: String(pass._id),
      purpose: 'EXIT',
      jti: pass.qr.exitJti,
      expiresAt: pass.exitWindowEnd ?? pass.plannedReturnAt,
    });
  }
  if (
    (pass.status === 'CHECKED_OUT' || pass.status === 'OVERDUE') &&
    pass.qr?.entryJti &&
    !pass.qr.entryConsumedAt
  ) {
    return signQrToken({
      passId: String(pass._id),
      purpose: 'ENTRY',
      jti: pass.qr.entryJti,
      expiresAt: null,
    });
  }
  return null;
}

export function serializeGatePassDto(
  pass: IGatePass,
  options: { includeStudentQrToken?: boolean } = {},
): GatePassDto {
  return {
    id: String(pass._id),
    passCode: pass.passCode,
    studentId: String(pass.studentId),
    studentName: pass.studentName,
    studentRollNumber: pass.studentRollNumber,
    hostelId: String(pass.hostelId),
    hostelCode: pass.hostelCode,
    hostelName: pass.hostelName,
    blockId: String(pass.blockId),
    blockCode: pass.blockCode,
    roomId: String(pass.roomId),
    roomNumber: pass.roomNumber,
    passType: pass.passType,
    status: pass.status,
    priority: pass.priority,
    destination: pass.destination,
    reason: pass.reason,
    plannedOutAt: pass.plannedOutAt.toISOString(),
    plannedReturnAt: pass.plannedReturnAt.toISOString(),
    exitWindowEnd: pass.exitWindowEnd?.toISOString() ?? null,
    overdueAt: pass.overdueAt?.toISOString() ?? null,
    reviewedBy: pass.reviewedBy ? String(pass.reviewedBy) : null,
    reviewedAt: pass.reviewedAt?.toISOString() ?? null,
    reviewNote: pass.reviewNote ?? null,
    cancelledAt: pass.cancelledAt?.toISOString() ?? null,
    cancellationNote: pass.cancellationNote ?? null,
    actualOutAt: pass.actualOutAt?.toISOString() ?? null,
    exitGate: pass.exitGate ?? null,
    exitVerificationMethod: pass.exitVerificationMethod ?? null,
    actualInAt: pass.actualInAt?.toISOString() ?? null,
    entryGate: pass.entryGate ?? null,
    entryVerificationMethod: pass.entryVerificationMethod ?? null,
    isLateReturn: pass.isLateReturn,
    lateByMinutes: pass.lateByMinutes,
    markedOverdueAt: pass.markedOverdueAt?.toISOString() ?? null,
    qrToken: options.includeStudentQrToken ? computeActiveQrTokenForStudent(pass) : null,
    createdAt: pass.createdAt.toISOString(),
    updatedAt: pass.updatedAt.toISOString(),
  };
}

export function serializeGuardMaskedDto(
  pass: IGatePass,
  studentMeta?: { profilePhotoUrl?: string; emergencyContactPhone?: string } | null,
): GatePassGuardMaskedDto {
  const exposeEmergencyPhone = pass.status === 'OVERDUE' || pass.passType === 'EMERGENCY';
  return {
    id: String(pass._id),
    passCode: pass.passCode,
    passType: pass.passType,
    status: pass.status,
    plannedOutAt: pass.plannedOutAt.toISOString(),
    plannedReturnAt: pass.plannedReturnAt.toISOString(),
    exitWindowEnd: pass.exitWindowEnd?.toISOString() ?? null,
    actualOutAt: pass.actualOutAt?.toISOString() ?? null,
    exitGate: pass.exitGate ?? null,
    actualInAt: pass.actualInAt?.toISOString() ?? null,
    entryGate: pass.entryGate ?? null,
    isLateReturn: pass.isLateReturn,
    lateByMinutes: pass.lateByMinutes,
    student: {
      id: String(pass.studentId),
      fullName: pass.studentName,
      institutionalId: pass.studentRollNumber,
      profilePhotoUrl: studentMeta?.profilePhotoUrl,
      hostelCode: pass.hostelCode,
      hostelName: pass.hostelName,
      blockCode: pass.blockCode,
      roomNumber: pass.roomNumber,
      ...(exposeEmergencyPhone && studentMeta?.emergencyContactPhone
        ? { emergencyContactPhone: studentMeta.emergencyContactPhone }
        : {}),
    },
  };
}

async function getWardenAssignedHostelIds(wardenId: string): Promise<Types.ObjectId[]> {
  const wardenOid = assertObjectId(wardenId, 'wardenId');
  const assignments = await WardenAssignmentModel.find({
    wardenId: wardenOid,
    isActive: true,
  })
    .select('hostelId')
    .lean();
  return assignments.map((a) => a.hostelId);
}

async function assertWardenHostelAccess(
  actorId: string,
  hostelId: Types.ObjectId,
  meta: RequestMetaContext,
): Promise<void> {
  const assigned = await WardenAssignmentModel.findOne({
    wardenId: assertObjectId(actorId, 'wardenId'),
    hostelId,
    isActive: true,
  })
    .select('_id')
    .lean();

  if (!assigned) {
    await recordAuditEvent({
      actorId,
      actorRole: 'WARDEN',
      action: 'UNAUTHORIZED_SCOPE_ATTEMPT',
      entityType: 'Hostel',
      entityId: String(hostelId),
      hostelId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    throw new AppError(
      403,
      ERROR_CODES.FORBIDDEN_HOSTEL_SCOPE,
      'Warden is not assigned to this hostel',
    );
  }
}

/**
 * Lazily expires stale APPROVED passes and marks overdue CHECKED_OUT passes.
 * Idempotent & safe across concurrent calls.
 */
export async function syncLazyPassExpiriesAndOverdue(filter: {
  studentId?: Types.ObjectId;
  hostelIds?: Types.ObjectId[];
  now?: Date;
}): Promise<{ expiredCount: number; overdueCount: number }> {
  const now = filter.now ?? nowUtc();
  const baseScope: Record<string, unknown> = {};
  if (filter.studentId) baseScope.studentId = filter.studentId;
  if (filter.hostelIds) baseScope.hostelId = { $in: filter.hostelIds };

  let expiredCount = 0;
  let overdueCount = 0;

  const staleApproved = await GatePassModel.find({
    ...baseScope,
    status: 'APPROVED',
    exitWindowEnd: { $lt: now },
  })
    .select('_id')
    .lean();

  for (const candidate of staleApproved) {
    const expiredDoc = await GatePassModel.findOneAndUpdate(
      {
        _id: candidate._id,
        status: 'APPROVED',
        exitWindowEnd: { $lt: now },
      },
      {
        $set: {
          status: 'EXPIRED',
          expiredAt: now,
          'qr.revokedAt': now,
        },
      },
      { returnDocument: 'after' },
    );
    if (expiredDoc) {
      expiredCount += 1;
      await recordAuditEvent({
        actorRole: 'SYSTEM',
        action: 'PASS_EXPIRED',
        entityType: 'GatePass',
        entityId: String(expiredDoc._id),
        hostelId: expiredDoc.hostelId,
        metadata: { passCode: expiredDoc.passCode, trigger: 'LAZY_CHECK' },
      });
      await dispatchPassEvent({
        kind: 'PASS_EXPIRED',
        pass: expiredDoc,
        previousStatus: 'APPROVED',
      });
    }
  }

  const overdueCandidates = await GatePassModel.find({
    ...baseScope,
    status: 'CHECKED_OUT',
    overdueAt: { $lt: now },
  })
    .select('_id')
    .lean();

  for (const candidate of overdueCandidates) {
    const overdueDoc = await GatePassModel.findOneAndUpdate(
      {
        _id: candidate._id,
        status: 'CHECKED_OUT',
        overdueAt: { $lt: now },
      },
      {
        $set: {
          status: 'OVERDUE',
          markedOverdueAt: now,
          isLateReturn: true,
        },
      },
      { returnDocument: 'after' },
    );
    if (overdueDoc) {
      overdueCount += 1;
      await recordAuditEvent({
        actorRole: 'SYSTEM',
        action: 'PASS_MARKED_OVERDUE',
        entityType: 'GatePass',
        entityId: String(overdueDoc._id),
        hostelId: overdueDoc.hostelId,
        metadata: { passCode: overdueDoc.passCode, trigger: 'LAZY_CHECK' },
      });
      await dispatchPassEvent({
        kind: 'PASS_OVERDUE',
        pass: overdueDoc,
        previousStatus: 'CHECKED_OUT',
      });
    }
  }

  return { expiredCount, overdueCount };
}

export async function createGatePass(
  input: {
    studentId: string;
    passType: PassType;
    destination: string;
    reason: string;
    plannedOutAt: string;
    plannedReturnAt: string;
  },
  meta: RequestMetaContext = {},
): Promise<GatePassDto> {
  const now = nowUtc();
  const plannedOut = new Date(input.plannedOutAt);
  const plannedReturn = new Date(input.plannedReturnAt);

  if (plannedOut.getTime() < now.getTime() - 5 * 60_000) {
    throw new AppError(
      422,
      ERROR_CODES.RULE_VIOLATION,
      'plannedOutAt cannot be in the past beyond 5 minutes skew allowance',
    );
  }
  if (plannedReturn.getTime() <= plannedOut.getTime()) {
    throw new AppError(
      422,
      ERROR_CODES.RULE_VIOLATION,
      'plannedReturnAt must be strictly after plannedOutAt',
    );
  }

  const studentOid = assertObjectId(input.studentId, 'studentId');

  // Ensure stale passes don't block submission before transaction starts
  await syncLazyPassExpiriesAndOverdue({ studentId: studentOid, now });

  const createdPass = await runInTransaction(async (session) => {
    // Atomic per-student sequence bump serializes concurrent overlapping pass submissions in WiredTiger.
    const student = await UserModel.findOneAndUpdate(
      { _id: studentOid, role: 'STUDENT', status: 'ACTIVE' },
      { $inc: { passCreationSeq: 1 } },
      { returnDocument: 'after', session },
    );

    if (!student) {
      throw new AppError(403, ERROR_CODES.USER_INACTIVE, 'Active student account required');
    }

    const allocation = await StudentAllocationModel.findOne({
      studentId: student._id,
      isActive: true,
    }).session(session);
    if (!allocation) {
      throw new AppError(
        422,
        ERROR_CODES.NO_ACTIVE_ALLOCATION,
        'Student does not have an active hostel room allocation',
      );
    }

    const hostel = await HostelModel.findById(allocation.hostelId).session(session);
    const block = await BlockModel.findById(allocation.blockId).session(session);
    const room = await RoomModel.findById(allocation.roomId).session(session);
    if (!hostel || !hostel.isActive || !block || !room) {
      throw new AppError(
        422,
        ERROR_CODES.NO_ACTIVE_ALLOCATION,
        'Student active allocation references inactive infrastructure',
      );
    }

    const rule = await resolveEffectiveRule(hostel._id, session);
    const durationMs = plannedReturn.getTime() - plannedOut.getTime();

    if (input.passType === 'OUTING' && durationMs > rule.maxOutingHours * 3600_000) {
      throw new AppError(
        422,
        ERROR_CODES.RULE_VIOLATION,
        `OUTING duration cannot exceed ${rule.maxOutingHours} hours`,
      );
    }
    if (
      (input.passType === 'LEAVE' || input.passType === 'EMERGENCY') &&
      durationMs > rule.maxLeaveDays * 24 * 3600_000
    ) {
      throw new AppError(
        422,
        ERROR_CODES.RULE_VIOLATION,
        `${input.passType} duration cannot exceed ${rule.maxLeaveDays} days`,
      );
    }

    if (input.passType !== 'EMERGENCY') {
      for (const blackout of rule.blackoutDates) {
        const bStart = new Date(blackout.startDate).getTime();
        const bEnd = new Date(blackout.endDate).getTime();
        if (plannedOut.getTime() <= bEnd && plannedReturn.getTime() >= bStart) {
          throw new AppError(
            409,
            ERROR_CODES.BLACKOUT_DATE_CONFLICT,
            `Requested window overlaps blackout period: ${blackout.reason}`,
          );
        }
      }
    }

    const curfewBypass = input.passType === 'EMERGENCY' && rule.allowStudentEmergencyBypassCurfew;
    if (!curfewBypass) {
      const curfewStart = parseHhmmMinutes(rule.curfewStartTime);
      const curfewEnd = parseHhmmMinutes(rule.curfewEndTime);
      if (input.passType === 'OUTING') {
        if (outingCrossesCurfewStart(plannedOut, plannedReturn, curfewStart, curfewEnd)) {
          throw new AppError(
            422,
            ERROR_CODES.RULE_VIOLATION,
            `OUTING window cannot fall inside or cross curfew (${rule.curfewStartTime}–${rule.curfewEndTime} IST)`,
          );
        }
      } else {
        const outMin = getIstMinutesOfDay(plannedOut);
        const retMin = getIstMinutesOfDay(plannedReturn);
        if (
          isIstMinuteInCurfew(outMin, curfewStart, curfewEnd) ||
          isIstMinuteInCurfew(retMin, curfewStart, curfewEnd)
        ) {
          throw new AppError(
            422,
            ERROR_CODES.RULE_VIOLATION,
            `Planned exit/return time falls inside curfew (${rule.curfewStartTime}–${rule.curfewEndTime} IST)`,
          );
        }
      }
    }

    const activePasses = await GatePassModel.find({
      studentId: student._id,
      status: { $in: ACTIVE_PASS_STATUSES },
    }).session(session);

    const hasOverlap = activePasses.some(
      (existing) =>
        existing.plannedOutAt.getTime() < plannedReturn.getTime() &&
        existing.plannedReturnAt.getTime() > plannedOut.getTime(),
    );
    if (hasOverlap) {
      throw new AppError(
        409,
        ERROR_CODES.OVERLAPPING_PASS,
        'Requested pass overlaps an existing active gate pass',
      );
    }

    if (activePasses.length >= rule.maxActivePassesPerStudent) {
      throw new AppError(
        409,
        ERROR_CODES.ACTIVE_PASS_EXISTS,
        'Maximum active gate passes per student limit reached',
      );
    }

    const [created] = await GatePassModel.create(
      [
        {
          passCode: generatePassCode(now),
          studentId: student._id,
          studentName: student.fullName,
          studentRollNumber: student.institutionalId,
          hostelId: hostel._id,
          hostelCode: hostel.code,
          hostelName: hostel.name,
          blockId: block._id,
          blockCode: block.code,
          roomId: room._id,
          roomNumber: room.roomNumber,
          passType: input.passType,
          priority: input.passType === 'EMERGENCY' ? 'URGENT' : 'NORMAL',
          status: 'PENDING',
          destination: input.destination,
          reason: input.reason,
          plannedOutAt: plannedOut,
          plannedReturnAt: plannedReturn,
        },
      ],
      { session },
    );

    if (!created) {
      throw new AppError(500, ERROR_CODES.INTERNAL_ERROR, 'Failed to create gate pass');
    }

    await recordAuditEvent({
      actorId: student._id,
      actorRole: 'STUDENT',
      action: 'PASS_CREATED',
      entityType: 'GatePass',
      entityId: String(created._id),
      hostelId: hostel._id,
      metadata: {
        passCode: created.passCode,
        passType: created.passType,
        priority: created.priority,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      session,
    });

    return created;
  });

  await dispatchPassEvent({ kind: 'PASS_CREATED', pass: createdPass });
  return serializeGatePassDto(createdPass, { includeStudentQrToken: true });
}

export async function listStudentPasses(
  studentId: string,
  query: { page: number; limit: number; status?: PassStatus },
) {
  const studentOid = assertObjectId(studentId, 'studentId');
  await syncLazyPassExpiriesAndOverdue({ studentId: studentOid });

  const filter: Record<string, unknown> = { studentId: studentOid };
  if (query.status) {
    filter.status = query.status;
  }
  const skip = (query.page - 1) * query.limit;
  const [items, total] = await Promise.all([
    GatePassModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(query.limit),
    GatePassModel.countDocuments(filter),
  ]);

  return {
    items: items.map((p) => serializeGatePassDto(p, { includeStudentQrToken: true })),
    total,
    page: query.page,
    limit: query.limit,
  };
}

export async function getGatePassByIdForActor(
  passId: string,
  actor: { userId: string; role: string },
  meta: RequestMetaContext = {},
): Promise<GatePassDto> {
  const passOid = assertObjectId(passId, 'passId');
  await syncLazyPassExpiriesAndOverdue({});

  const pass = await GatePassModel.findById(passOid);
  if (!pass) {
    throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Gate pass not found');
  }

  if (actor.role === 'STUDENT') {
    if (String(pass.studentId) !== actor.userId) {
      await recordAuditEvent({
        actorId: actor.userId,
        actorRole: actor.role,
        action: 'UNAUTHORIZED_SCOPE_ATTEMPT',
        entityType: 'GatePass',
        entityId: passId,
        hostelId: pass.hostelId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      throw new AppError(403, ERROR_CODES.FORBIDDEN, 'Students may view only their own passes');
    }
    return serializeGatePassDto(pass, { includeStudentQrToken: true });
  }

  if (actor.role === 'WARDEN') {
    await assertWardenHostelAccess(actor.userId, pass.hostelId, meta);
    return serializeGatePassDto(pass, { includeStudentQrToken: false });
  }

  if (actor.role === 'ADMIN') {
    return serializeGatePassDto(pass, { includeStudentQrToken: false });
  }

  throw new AppError(
    403,
    ERROR_CODES.FORBIDDEN,
    'Use security guard lookup or movement endpoints for redacted verification views',
  );
}

export async function cancelGatePassByStudent(
  passId: string,
  studentId: string,
  note: string | undefined,
  meta: RequestMetaContext = {},
): Promise<GatePassDto> {
  const passOid = assertObjectId(passId, 'passId');
  const studentOid = assertObjectId(studentId, 'studentId');
  const now = nowUtc();

  const existingCheck = await GatePassModel.findById(passOid).select('studentId status').lean();
  if (!existingCheck) {
    throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Gate pass not found');
  }
  if (!existingCheck.studentId.equals(studentOid)) {
    await recordAuditEvent({
      actorId: studentId,
      actorRole: 'STUDENT',
      action: 'UNAUTHORIZED_SCOPE_ATTEMPT',
      entityType: 'GatePass',
      entityId: passId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    throw new AppError(403, ERROR_CODES.FORBIDDEN, 'Cannot cancel another student gate pass');
  }

  const prevStatus = existingCheck.status;

  const cancelled = await runInTransaction(async (session) => {
    const updated = await GatePassModel.findOneAndUpdate(
      {
        _id: passOid,
        studentId: studentOid,
        status: { $in: ['PENDING', 'APPROVED'] },
        'qr.exitConsumedAt': null,
      },
      {
        $set: {
          status: 'CANCELLED',
          cancelledAt: now,
          cancellationNote: note ?? null,
          'qr.revokedAt': now,
        },
      },
      { returnDocument: 'after', session },
    );

    if (!updated) {
      throw new AppError(
        409,
        ERROR_CODES.INVALID_STATE_TRANSITION,
        'Only PENDING or un-exited APPROVED gate passes can be cancelled',
      );
    }

    await recordAuditEvent({
      actorId: studentId,
      actorRole: 'STUDENT',
      action: 'PASS_CANCELLED',
      entityType: 'GatePass',
      entityId: String(updated._id),
      hostelId: updated.hostelId,
      metadata: { passCode: updated.passCode, previousStatus: prevStatus },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      session,
    });

    return updated;
  });

  await dispatchPassEvent({
    kind: 'PASS_CANCELLED',
    pass: cancelled,
    previousStatus: prevStatus,
  });

  return serializeGatePassDto(cancelled, { includeStudentQrToken: false });
}

export async function listWardenQueue(
  wardenId: string,
  query: { page: number; limit: number; hostelId?: string; passType?: PassType },
  meta: RequestMetaContext = {},
) {
  const assignedHostels = await getWardenAssignedHostelIds(wardenId);
  let targetHostels = assignedHostels;

  if (query.hostelId) {
    const requested = assertObjectId(query.hostelId, 'hostelId');
    await assertWardenHostelAccess(wardenId, requested, meta);
    targetHostels = [requested];
  }

  if (targetHostels.length === 0) {
    return { items: [], total: 0, page: query.page, limit: query.limit };
  }

  await syncLazyPassExpiriesAndOverdue({ hostelIds: targetHostels });

  const filter: Record<string, unknown> = {
    hostelId: { $in: targetHostels },
    status: 'PENDING',
  };
  if (query.passType) filter.passType = query.passType;

  const skip = (query.page - 1) * query.limit;
  const [items, total] = await Promise.all([
    GatePassModel.find(filter).sort({ priority: -1, createdAt: 1 }).skip(skip).limit(query.limit),
    GatePassModel.countDocuments(filter),
  ]);

  return {
    items: items.map((p) => serializeGatePassDto(p, { includeStudentQrToken: false })),
    total,
    page: query.page,
    limit: query.limit,
  };
}

export async function listOutsidePasses(
  actor: { userId: string; role: string },
  query: { page: number; limit: number; hostelId?: string; status?: 'CHECKED_OUT' | 'OVERDUE' },
  meta: RequestMetaContext = {},
) {
  let targetHostels: Types.ObjectId[] | undefined;

  if (actor.role === 'WARDEN') {
    const assigned = await getWardenAssignedHostelIds(actor.userId);
    if (query.hostelId) {
      const requested = assertObjectId(query.hostelId, 'hostelId');
      await assertWardenHostelAccess(actor.userId, requested, meta);
      targetHostels = [requested];
    } else {
      targetHostels = assigned;
    }
    if (targetHostels.length === 0) {
      return { items: [], total: 0, page: query.page, limit: query.limit };
    }
  } else if (actor.role === 'ADMIN') {
    if (query.hostelId) {
      targetHostels = [assertObjectId(query.hostelId, 'hostelId')];
    }
  } else {
    throw new AppError(403, ERROR_CODES.FORBIDDEN, 'Insufficient role permissions');
  }

  await syncLazyPassExpiriesAndOverdue({ hostelIds: targetHostels });

  const filter: Record<string, unknown> = {
    status: query.status ? query.status : { $in: OUTSIDE_PASS_STATUSES },
  };
  if (targetHostels) {
    filter.hostelId = { $in: targetHostels };
  }

  const skip = (query.page - 1) * query.limit;
  const [items, total] = await Promise.all([
    GatePassModel.find(filter).sort({ overdueAt: 1, actualOutAt: 1 }).skip(skip).limit(query.limit),
    GatePassModel.countDocuments(filter),
  ]);

  return {
    items: items.map((p) => serializeGatePassDto(p, { includeStudentQrToken: false })),
    total,
    page: query.page,
    limit: query.limit,
  };
}

export async function listWardenHistory(
  actor: { userId: string; role: string },
  query: {
    page: number;
    limit: number;
    hostelId?: string;
    status?: PassStatus;
    passType?: PassType;
  },
  meta: RequestMetaContext = {},
) {
  let targetHostels: Types.ObjectId[] | undefined;

  if (actor.role === 'WARDEN') {
    const assigned = await getWardenAssignedHostelIds(actor.userId);
    if (query.hostelId) {
      const requested = assertObjectId(query.hostelId, 'hostelId');
      await assertWardenHostelAccess(actor.userId, requested, meta);
      targetHostels = [requested];
    } else {
      targetHostels = assigned;
    }
    if (targetHostels.length === 0) {
      return { items: [], total: 0, page: query.page, limit: query.limit };
    }
  } else if (actor.role === 'ADMIN') {
    if (query.hostelId) {
      targetHostels = [assertObjectId(query.hostelId, 'hostelId')];
    }
  } else {
    throw new AppError(403, ERROR_CODES.FORBIDDEN, 'Insufficient role permissions');
  }

  await syncLazyPassExpiriesAndOverdue({ hostelIds: targetHostels });

  const filter: Record<string, unknown> = {};
  if (targetHostels) filter.hostelId = { $in: targetHostels };
  if (query.status) filter.status = query.status;
  if (query.passType) filter.passType = query.passType;

  const skip = (query.page - 1) * query.limit;
  const [items, total] = await Promise.all([
    GatePassModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(query.limit),
    GatePassModel.countDocuments(filter),
  ]);

  return {
    items: items.map((p) => serializeGatePassDto(p, { includeStudentQrToken: false })),
    total,
    page: query.page,
    limit: query.limit,
  };
}

export async function getApplicableRuleForActor(actor: { userId: string; role: string }) {
  if (actor.role === 'SECURITY_GUARD') {
    throw new AppError(
      403,
      ERROR_CODES.FORBIDDEN,
      'Gate pass rules endpoint is not available to guards',
    );
  }

  if (actor.role === 'STUDENT') {
    const alloc = await StudentAllocationModel.findOne({
      studentId: assertObjectId(actor.userId, 'studentId'),
      isActive: true,
    })
      .select('hostelId')
      .lean();
    if (alloc) {
      return resolveEffectiveRule(alloc.hostelId, null);
    }
  } else if (actor.role === 'WARDEN') {
    const assigned = await getWardenAssignedHostelIds(actor.userId);
    if (assigned[0]) {
      return resolveEffectiveRule(assigned[0], null);
    }
  }

  const globalRule = await GatePassRuleModel.findOne({ hostelId: null }).lean();
  if (globalRule) return globalRule;
  return {
    hostelId: null,
    curfewStartTime: '21:30',
    curfewEndTime: '05:30',
    maxOutingHours: 12,
    maxLeaveDays: 15,
    maxActivePassesPerStudent: 1,
    exitGraceMinutes: 120,
    returnGraceMinutes: 15,
    allowStudentEmergencyBypassCurfew: true,
    blackoutDates: [],
  };
}

export async function approveGatePassByWarden(
  passId: string,
  wardenId: string,
  input: { plannedReturnAt?: string; reviewNote?: string },
  meta: RequestMetaContext = {},
): Promise<GatePassDto> {
  const passOid = assertObjectId(passId, 'passId');
  const wardenOid = assertObjectId(wardenId, 'wardenId');
  const now = nowUtc();

  const preCheck = await GatePassModel.findById(passOid);
  if (!preCheck) {
    throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Gate pass not found');
  }

  if (preCheck.studentId.equals(wardenOid)) {
    throw new AppError(403, ERROR_CODES.SELF_ACTION_FORBIDDEN, 'Cannot approve your own gate pass');
  }

  await assertWardenHostelAccess(wardenId, preCheck.hostelId, meta);

  const approved = await runInTransaction(async (session) => {
    const current = await GatePassModel.findById(passOid).session(session);
    if (!current) {
      throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Gate pass not found');
    }

    const student = await UserModel.findById(current.studentId).select('status').session(session);
    if (!student || student.status !== 'ACTIVE') {
      throw new AppError(
        403,
        ERROR_CODES.USER_INACTIVE,
        'Cannot approve pass for suspended or inactive student account',
      );
    }

    const effectiveReturn = input.plannedReturnAt
      ? new Date(input.plannedReturnAt)
      : current.plannedReturnAt;
    if (
      effectiveReturn.getTime() <= current.plannedOutAt.getTime() ||
      effectiveReturn.getTime() <= now.getTime()
    ) {
      throw new AppError(
        422,
        ERROR_CODES.RULE_VIOLATION,
        'Approved return timestamp must be in the future and after plannedOutAt',
      );
    }

    const rule = await resolveEffectiveRule(current.hostelId, session);
    const baseExitStart = Math.max(now.getTime(), current.plannedOutAt.getTime());
    const exitWindowCandidate = baseExitStart + rule.exitGraceMinutes * 60_000;
    const exitWindowEnd = new Date(Math.min(effectiveReturn.getTime(), exitWindowCandidate));
    const overdueAt = new Date(effectiveReturn.getTime() + rule.returnGraceMinutes * 60_000);

    const exitJti = crypto.randomUUID();
    const entryJti = crypto.randomUUID();

    const updated = await GatePassModel.findOneAndUpdate(
      { _id: current._id, status: 'PENDING' },
      {
        $set: {
          status: 'APPROVED',
          plannedReturnAt: effectiveReturn,
          exitWindowEnd,
          overdueAt,
          reviewedBy: wardenOid,
          reviewedAt: now,
          reviewNote: input.reviewNote ?? null,
          qr: {
            exitJti,
            entryJti,
            issuedAt: now,
            exitConsumedAt: null,
            entryConsumedAt: null,
            exitIdempotencyKey: null,
            entryIdempotencyKey: null,
            revokedAt: null,
          },
        },
      },
      { returnDocument: 'after', session },
    );

    if (!updated) {
      throw new AppError(
        409,
        ERROR_CODES.INVALID_STATE_TRANSITION,
        'Gate pass is no longer in PENDING state',
      );
    }

    await recordAuditEvent({
      actorId: wardenOid,
      actorRole: 'WARDEN',
      action: 'PASS_APPROVED',
      entityType: 'GatePass',
      entityId: String(updated._id),
      hostelId: updated.hostelId,
      metadata: {
        passCode: updated.passCode,
        exitWindowEnd: exitWindowEnd.toISOString(),
        overdueAt: overdueAt.toISOString(),
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      session,
    });

    return updated;
  });

  await dispatchPassEvent({
    kind: 'PASS_APPROVED',
    pass: approved,
    previousStatus: 'PENDING',
  });

  return serializeGatePassDto(approved, { includeStudentQrToken: false });
}

export async function rejectGatePassByWarden(
  passId: string,
  wardenId: string,
  reason: string,
  meta: RequestMetaContext = {},
): Promise<GatePassDto> {
  const passOid = assertObjectId(passId, 'passId');
  const wardenOid = assertObjectId(wardenId, 'wardenId');
  const now = nowUtc();

  const preCheck = await GatePassModel.findById(passOid);
  if (!preCheck) {
    throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Gate pass not found');
  }
  await assertWardenHostelAccess(wardenId, preCheck.hostelId, meta);

  const rejected = await runInTransaction(async (session) => {
    const updated = await GatePassModel.findOneAndUpdate(
      { _id: passOid, status: 'PENDING' },
      {
        $set: {
          status: 'REJECTED',
          reviewedBy: wardenOid,
          reviewedAt: now,
          reviewNote: reason,
        },
      },
      { returnDocument: 'after', session },
    );

    if (!updated) {
      throw new AppError(
        409,
        ERROR_CODES.INVALID_STATE_TRANSITION,
        'Gate pass is no longer in PENDING state',
      );
    }

    await recordAuditEvent({
      actorId: wardenOid,
      actorRole: 'WARDEN',
      action: 'PASS_REJECTED',
      entityType: 'GatePass',
      entityId: String(updated._id),
      hostelId: updated.hostelId,
      metadata: { passCode: updated.passCode, reason },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      session,
    });

    return updated;
  });

  await dispatchPassEvent({
    kind: 'PASS_REJECTED',
    pass: rejected,
    previousStatus: 'PENDING',
  });

  return serializeGatePassDto(rejected, { includeStudentQrToken: false });
}

export async function extendGatePassByWarden(
  passId: string,
  wardenId: string,
  input: { plannedReturnAt: string; reason: string },
  meta: RequestMetaContext = {},
): Promise<GatePassDto> {
  const passOid = assertObjectId(passId, 'passId');
  const wardenOid = assertObjectId(wardenId, 'wardenId');
  const nextReturn = new Date(input.plannedReturnAt);
  const now = nowUtc();

  const preCheck = await GatePassModel.findById(passOid);
  if (!preCheck) {
    throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Gate pass not found');
  }
  await assertWardenHostelAccess(wardenId, preCheck.hostelId, meta);

  const extended = await runInTransaction(async (session) => {
    const current = await GatePassModel.findById(passOid).session(session);
    if (!current) {
      throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Gate pass not found');
    }
    if (!['APPROVED', 'CHECKED_OUT', 'OVERDUE'].includes(current.status)) {
      throw new AppError(
        409,
        ERROR_CODES.INVALID_STATE_TRANSITION,
        `Cannot extend gate pass in ${current.status} status`,
      );
    }
    if (
      nextReturn.getTime() <= current.plannedReturnAt.getTime() ||
      nextReturn.getTime() <= now.getTime()
    ) {
      throw new AppError(
        422,
        ERROR_CODES.RULE_VIOLATION,
        'Extended plannedReturnAt must be later than current plannedReturnAt and current server time',
      );
    }

    const rule = await resolveEffectiveRule(current.hostelId, session);
    const nextOverdueAt = new Date(nextReturn.getTime() + rule.returnGraceMinutes * 60_000);

    const updated = await GatePassModel.findOneAndUpdate(
      { _id: current._id, status: { $in: ['APPROVED', 'CHECKED_OUT', 'OVERDUE'] } },
      {
        $set: {
          plannedReturnAt: nextReturn,
          overdueAt: nextOverdueAt,
          extensionNote: input.reason,
          extendedBy: wardenOid,
        },
      },
      { returnDocument: 'after', session },
    );

    if (!updated) {
      throw new AppError(
        409,
        ERROR_CODES.INVALID_STATE_TRANSITION,
        'Gate pass state changed concurrently during extension',
      );
    }

    await recordAuditEvent({
      actorId: wardenOid,
      actorRole: 'WARDEN',
      action: 'PASS_EXTENDED',
      entityType: 'GatePass',
      entityId: String(updated._id),
      hostelId: updated.hostelId,
      metadata: {
        passCode: updated.passCode,
        previousReturnAt: current.plannedReturnAt.toISOString(),
        nextReturnAt: nextReturn.toISOString(),
        reason: input.reason,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      session,
    });

    return updated;
  });

  await dispatchPassEvent({
    kind: 'PASS_EXTENDED',
    pass: extended,
    previousStatus: extended.status,
  });

  return serializeGatePassDto(extended, { includeStudentQrToken: false });
}

async function fetchStudentGuardMeta(studentId: Types.ObjectId) {
  return UserModel.findById(studentId)
    .select('status profilePhotoUrl emergencyContactPhone')
    .lean();
}

async function executeAtomicGateMovement(input: {
  passId: Types.ObjectId;
  scanType: ScanType;
  expectedJti?: string;
  gateId: string;
  idempotencyKey: string;
  guardId: Types.ObjectId;
  verificationMethod: VerificationMethod;
  reason?: string;
  meta: RequestMetaContext;
}): Promise<VerifyScanResponseDto> {
  const now = nowUtc();
  const existing = await GatePassModel.findById(input.passId);
  if (!existing) {
    throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Gate pass not found');
  }

  const studentDoc = await fetchStudentGuardMeta(existing.studentId);

  if (input.scanType === 'EXIT') {
    // Phase-aware idempotency check
    if (existing.qr?.exitIdempotencyKey === input.idempotencyKey && existing.actualOutAt) {
      return {
        verified: true,
        idempotentReplay: true,
        scanType: 'EXIT',
        verificationMethod: existing.exitVerificationMethod ?? input.verificationMethod,
        gateId: existing.exitGate ?? input.gateId,
        passCode: existing.passCode,
        newStatus: existing.status,
        timestamp: existing.actualOutAt.toISOString(),
        isLateReturn: existing.isLateReturn,
        lateByMinutes: existing.lateByMinutes,
        student: serializeGuardMaskedDto(existing, studentDoc).student,
      };
    }

    // No unapproved exit when student account is deactivated or suspended
    if (!studentDoc || studentDoc.status !== 'ACTIVE') {
      await recordAuditEvent({
        actorId: input.guardId,
        actorRole: 'SECURITY_GUARD',
        action: 'QR_INVALID_OR_EXPIRED_ATTEMPT',
        entityType: 'GatePass',
        entityId: String(existing._id),
        hostelId: existing.hostelId,
        metadata: { scanType: 'EXIT', reason: 'STUDENT_ACCOUNT_INACTIVE', gateId: input.gateId },
        ipAddress: input.meta.ipAddress,
        userAgent: input.meta.userAgent,
      });
      throw new AppError(
        403,
        ERROR_CODES.USER_INACTIVE,
        'Student account is deactivated or suspended; exit blocked',
      );
    }

    if (input.expectedJti && existing.qr?.exitJti !== input.expectedJti) {
      await recordAuditEvent({
        actorId: input.guardId,
        actorRole: 'SECURITY_GUARD',
        action: 'QR_INVALID_OR_EXPIRED_ATTEMPT',
        entityType: 'GatePass',
        entityId: String(existing._id),
        hostelId: existing.hostelId,
        metadata: { scanType: 'EXIT', reason: 'JTI_MISMATCH', gateId: input.gateId },
        ipAddress: input.meta.ipAddress,
        userAgent: input.meta.userAgent,
      });
      throw new AppError(409, ERROR_CODES.INVALID_SCAN_PHASE, 'QR exit nonce does not match pass');
    }

    const updated = await runInTransaction(async (session) => {
      const atomicFilter: Record<string, unknown> = {
        _id: input.passId,
        status: 'APPROVED',
        'qr.exitConsumedAt': null,
        'qr.revokedAt': null,
        exitWindowEnd: { $gte: now },
      };
      if (input.expectedJti) {
        atomicFilter['qr.exitJti'] = input.expectedJti;
      }

      const doc = await GatePassModel.findOneAndUpdate(
        atomicFilter,
        {
          $set: {
            status: 'CHECKED_OUT',
            actualOutAt: now,
            exitGuardId: input.guardId,
            exitGate: input.gateId,
            exitVerificationMethod: input.verificationMethod,
            'qr.exitConsumedAt': now,
            'qr.exitIdempotencyKey': input.idempotencyKey,
          },
        },
        { returnDocument: 'after', session },
      );

      if (!doc) {
        return null;
      }

      await recordAuditEvent({
        actorId: input.guardId,
        actorRole: 'SECURITY_GUARD',
        action:
          input.verificationMethod === 'MANUAL_FALLBACK'
            ? 'MANUAL_FALLBACK_EXIT'
            : 'QR_EXIT_VERIFIED',
        entityType: 'GatePass',
        entityId: String(doc._id),
        hostelId: doc.hostelId,
        metadata: {
          passCode: doc.passCode,
          gateId: input.gateId,
          verificationMethod: input.verificationMethod,
          ...(input.reason ? { reason: input.reason } : {}),
        },
        ipAddress: input.meta.ipAddress,
        userAgent: input.meta.userAgent,
        session,
      });

      return doc;
    });

    if (!updated) {
      const latest = await GatePassModel.findById(input.passId);
      if (latest?.qr?.exitIdempotencyKey === input.idempotencyKey && latest.actualOutAt) {
        return {
          verified: true,
          idempotentReplay: true,
          scanType: 'EXIT',
          verificationMethod: latest.exitVerificationMethod ?? input.verificationMethod,
          gateId: latest.exitGate ?? input.gateId,
          passCode: latest.passCode,
          newStatus: latest.status,
          timestamp: latest.actualOutAt.toISOString(),
          isLateReturn: latest.isLateReturn,
          lateByMinutes: latest.lateByMinutes,
          student: serializeGuardMaskedDto(latest, studentDoc).student,
        };
      }

      if (latest?.status === 'APPROVED' && latest.exitWindowEnd && latest.exitWindowEnd < now) {
        await syncLazyPassExpiriesAndOverdue({ studentId: latest.studentId, now });
        await recordAuditEvent({
          actorId: input.guardId,
          actorRole: 'SECURITY_GUARD',
          action: 'QR_INVALID_OR_EXPIRED_ATTEMPT',
          entityType: 'GatePass',
          entityId: String(latest._id),
          hostelId: latest.hostelId,
          metadata: { scanType: 'EXIT', gateId: input.gateId, reason: 'EXIT_WINDOW_ELAPSED' },
          ipAddress: input.meta.ipAddress,
          userAgent: input.meta.userAgent,
        });
        throw new AppError(410, ERROR_CODES.PASS_EXPIRED, 'Gate pass exit window has expired');
      }

      if (latest?.status === 'EXPIRED') {
        await recordAuditEvent({
          actorId: input.guardId,
          actorRole: 'SECURITY_GUARD',
          action: 'QR_INVALID_OR_EXPIRED_ATTEMPT',
          entityType: 'GatePass',
          entityId: String(latest._id),
          hostelId: latest.hostelId,
          metadata: { scanType: 'EXIT', gateId: input.gateId, reason: 'PASS_EXPIRED' },
          ipAddress: input.meta.ipAddress,
          userAgent: input.meta.userAgent,
        });
        throw new AppError(410, ERROR_CODES.PASS_EXPIRED, 'Gate pass has expired');
      }

      if (latest && (latest.status === 'CHECKED_OUT' || latest.status === 'OVERDUE')) {
        await recordAuditEvent({
          actorId: input.guardId,
          actorRole: 'SECURITY_GUARD',
          action: 'QR_DUPLICATE_ATTEMPT',
          entityType: 'GatePass',
          entityId: String(latest._id),
          hostelId: latest.hostelId,
          metadata: { scanType: 'EXIT', gateId: input.gateId },
          ipAddress: input.meta.ipAddress,
          userAgent: input.meta.userAgent,
        });
        throw new AppError(
          409,
          ERROR_CODES.PASS_ALREADY_CHECKED_OUT,
          'This gate pass has already been used for exit',
        );
      }

      if (latest?.status === 'COMPLETED') {
        await recordAuditEvent({
          actorId: input.guardId,
          actorRole: 'SECURITY_GUARD',
          action: 'QR_DUPLICATE_ATTEMPT',
          entityType: 'GatePass',
          entityId: String(latest._id),
          hostelId: latest.hostelId,
          metadata: { scanType: 'EXIT', gateId: input.gateId },
          ipAddress: input.meta.ipAddress,
          userAgent: input.meta.userAgent,
        });
        throw new AppError(
          409,
          ERROR_CODES.PASS_ALREADY_COMPLETED,
          'This gate pass has already completed return',
        );
      }

      await recordAuditEvent({
        actorId: input.guardId,
        actorRole: 'SECURITY_GUARD',
        action: 'QR_INVALID_OR_EXPIRED_ATTEMPT',
        entityType: 'GatePass',
        entityId: String(input.passId),
        hostelId: existing.hostelId,
        metadata: { scanType: 'EXIT', gateId: input.gateId, currentStatus: latest?.status },
        ipAddress: input.meta.ipAddress,
        userAgent: input.meta.userAgent,
      });
      throw new AppError(
        409,
        ERROR_CODES.INVALID_SCAN_PHASE,
        `Exit scan invalid for pass in ${latest?.status ?? existing.status} state`,
      );
    }

    await dispatchPassEvent({
      kind: input.verificationMethod === 'MANUAL_FALLBACK' ? 'MANUAL_VERIFICATION' : 'PASS_EXITED',
      pass: updated,
      previousStatus: 'APPROVED',
      verificationMethod: input.verificationMethod,
      gateId: input.gateId,
    });

    return {
      verified: true,
      idempotentReplay: false,
      scanType: 'EXIT',
      verificationMethod: input.verificationMethod,
      gateId: input.gateId,
      passCode: updated.passCode,
      newStatus: updated.status,
      timestamp: updated.actualOutAt!.toISOString(),
      isLateReturn: updated.isLateReturn,
      lateByMinutes: updated.lateByMinutes,
      student: serializeGuardMaskedDto(updated, studentDoc).student,
    };
  }

  // ENTRY verification: permitted even when overdue or student account deactivated,
  // strictly valid ONLY in outside state (CHECKED_OUT / OVERDUE) and consumed once.
  if (existing.qr?.entryIdempotencyKey === input.idempotencyKey && existing.actualInAt) {
    return {
      verified: true,
      idempotentReplay: true,
      scanType: 'ENTRY',
      verificationMethod: existing.entryVerificationMethod ?? input.verificationMethod,
      gateId: existing.entryGate ?? input.gateId,
      passCode: existing.passCode,
      newStatus: existing.status,
      timestamp: existing.actualInAt.toISOString(),
      isLateReturn: existing.isLateReturn,
      lateByMinutes: existing.lateByMinutes,
      student: serializeGuardMaskedDto(existing, studentDoc).student,
    };
  }

  if (input.expectedJti && existing.qr?.entryJti !== input.expectedJti) {
    await recordAuditEvent({
      actorId: input.guardId,
      actorRole: 'SECURITY_GUARD',
      action: 'QR_INVALID_OR_EXPIRED_ATTEMPT',
      entityType: 'GatePass',
      entityId: String(existing._id),
      hostelId: existing.hostelId,
      metadata: { scanType: 'ENTRY', reason: 'JTI_MISMATCH', gateId: input.gateId },
      ipAddress: input.meta.ipAddress,
      userAgent: input.meta.userAgent,
    });
    throw new AppError(409, ERROR_CODES.INVALID_SCAN_PHASE, 'QR entry nonce does not match pass');
  }

  const isPastOverdueBoundary =
    existing.status === 'OVERDUE' ||
    Boolean(existing.overdueAt && now.getTime() > existing.overdueAt.getTime());
  const isLate = isPastOverdueBoundary || now.getTime() > existing.plannedReturnAt.getTime();
  const lateMinutes = isLate
    ? Math.max(1, Math.ceil((now.getTime() - existing.plannedReturnAt.getTime()) / 60_000))
    : 0;
  const preservedOverdueAt = existing.markedOverdueAt ?? (isPastOverdueBoundary ? now : null);

  let previousStatusBeforeReturn: PassStatus = existing.status;

  const completed = await runInTransaction(async (session) => {
    const atomicFilter: Record<string, unknown> = {
      _id: input.passId,
      status: { $in: ['CHECKED_OUT', 'OVERDUE'] },
      'qr.entryConsumedAt': null,
      'qr.revokedAt': null,
    };
    if (input.expectedJti) {
      atomicFilter['qr.entryJti'] = input.expectedJti;
    }

    const prevDoc = await GatePassModel.findOne(atomicFilter).select('status').session(session);
    if (!prevDoc) {
      return null;
    }
    previousStatusBeforeReturn = prevDoc.status;

    const doc = await GatePassModel.findOneAndUpdate(
      atomicFilter,
      {
        $set: {
          status: 'COMPLETED',
          actualInAt: now,
          entryGuardId: input.guardId,
          entryGate: input.gateId,
          entryVerificationMethod: input.verificationMethod,
          isLateReturn: isLate,
          lateByMinutes: lateMinutes,
          markedOverdueAt: preservedOverdueAt,
          'qr.entryConsumedAt': now,
          'qr.entryIdempotencyKey': input.idempotencyKey,
        },
      },
      { returnDocument: 'after', session },
    );

    if (!doc) {
      return null;
    }

    await recordAuditEvent({
      actorId: input.guardId,
      actorRole: 'SECURITY_GUARD',
      action:
        input.verificationMethod === 'MANUAL_FALLBACK'
          ? 'MANUAL_FALLBACK_ENTRY'
          : 'QR_ENTRY_VERIFIED',
      entityType: 'GatePass',
      entityId: String(doc._id),
      hostelId: doc.hostelId,
      metadata: {
        passCode: doc.passCode,
        gateId: input.gateId,
        verificationMethod: input.verificationMethod,
        isLateReturn: isLate,
        lateByMinutes: lateMinutes,
        ...(input.reason ? { reason: input.reason } : {}),
      },
      ipAddress: input.meta.ipAddress,
      userAgent: input.meta.userAgent,
      session,
    });

    return doc;
  });

  if (!completed) {
    const latest = await GatePassModel.findById(input.passId);
    if (latest?.qr?.entryIdempotencyKey === input.idempotencyKey && latest.actualInAt) {
      return {
        verified: true,
        idempotentReplay: true,
        scanType: 'ENTRY',
        verificationMethod: latest.entryVerificationMethod ?? input.verificationMethod,
        gateId: latest.entryGate ?? input.gateId,
        passCode: latest.passCode,
        newStatus: latest.status,
        timestamp: latest.actualInAt.toISOString(),
        isLateReturn: latest.isLateReturn,
        lateByMinutes: latest.lateByMinutes,
        student: serializeGuardMaskedDto(latest, studentDoc).student,
      };
    }

    if (latest?.status === 'COMPLETED') {
      await recordAuditEvent({
        actorId: input.guardId,
        actorRole: 'SECURITY_GUARD',
        action: 'QR_DUPLICATE_ATTEMPT',
        entityType: 'GatePass',
        entityId: String(latest._id),
        hostelId: latest.hostelId,
        metadata: { scanType: 'ENTRY', gateId: input.gateId },
        ipAddress: input.meta.ipAddress,
        userAgent: input.meta.userAgent,
      });
      throw new AppError(
        409,
        ERROR_CODES.PASS_ALREADY_COMPLETED,
        'This gate pass has already recorded entry',
      );
    }

    await recordAuditEvent({
      actorId: input.guardId,
      actorRole: 'SECURITY_GUARD',
      action: 'QR_INVALID_OR_EXPIRED_ATTEMPT',
      entityType: 'GatePass',
      entityId: String(input.passId),
      hostelId: existing.hostelId,
      metadata: { scanType: 'ENTRY', gateId: input.gateId, currentStatus: latest?.status },
      ipAddress: input.meta.ipAddress,
      userAgent: input.meta.userAgent,
    });
    throw new AppError(
      409,
      ERROR_CODES.INVALID_SCAN_PHASE,
      `Entry scan invalid for pass in ${latest?.status ?? existing.status} state`,
    );
  }

  await dispatchPassEvent({
    kind: input.verificationMethod === 'MANUAL_FALLBACK' ? 'MANUAL_VERIFICATION' : 'PASS_RETURNED',
    pass: completed,
    previousStatus: previousStatusBeforeReturn,
    verificationMethod: input.verificationMethod,
    gateId: input.gateId,
  });

  return {
    verified: true,
    idempotentReplay: false,
    scanType: 'ENTRY',
    verificationMethod: input.verificationMethod,
    gateId: input.gateId,
    passCode: completed.passCode,
    newStatus: completed.status,
    timestamp: completed.actualInAt!.toISOString(),
    isLateReturn: completed.isLateReturn,
    lateByMinutes: completed.lateByMinutes,
    student: serializeGuardMaskedDto(completed, studentDoc).student,
  };
}

export async function verifyQrScanByGuard(
  input: {
    qrToken: string;
    scanType: ScanType;
    gateId: string;
    idempotencyKey: string;
    guardId: string;
  },
  meta: RequestMetaContext = {},
): Promise<VerifyScanResponseDto> {
  const guardOid = assertObjectId(input.guardId, 'guardId');
  const now = nowUtc();

  let claims;
  try {
    claims = verifyQrTokenSignature(input.qrToken);
  } catch (err) {
    await recordAuditEvent({
      actorId: guardOid,
      actorRole: 'SECURITY_GUARD',
      action: 'QR_INVALID_OR_EXPIRED_ATTEMPT',
      entityType: 'GatePass',
      entityId: 'UNKNOWN',
      metadata: {
        scanType: input.scanType,
        gateId: input.gateId,
        error: err instanceof AppError ? err.code : 'INVALID_QR',
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    throw err;
  }

  if (claims.pur !== input.scanType) {
    await recordAuditEvent({
      actorId: guardOid,
      actorRole: 'SECURITY_GUARD',
      action: 'QR_INVALID_OR_EXPIRED_ATTEMPT',
      entityType: 'GatePass',
      entityId: claims.pid,
      metadata: {
        expectedPurpose: input.scanType,
        tokenPurpose: claims.pur,
        gateId: input.gateId,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    throw new AppError(
      409,
      ERROR_CODES.INVALID_SCAN_PHASE,
      `QR pass credential is bound to ${claims.pur}, cannot be used for ${input.scanType}`,
    );
  }

  if (input.scanType === 'EXIT' && isExitTokenExpired(claims, now)) {
    const passDoc = await GatePassModel.findById(claims.pid);
    if (passDoc?.qr?.exitIdempotencyKey === input.idempotencyKey && passDoc.actualOutAt) {
      const studentDoc = await fetchStudentGuardMeta(passDoc.studentId);
      return {
        verified: true,
        idempotentReplay: true,
        scanType: 'EXIT',
        verificationMethod: passDoc.exitVerificationMethod ?? 'QR_SCAN',
        gateId: passDoc.exitGate ?? input.gateId,
        passCode: passDoc.passCode,
        newStatus: passDoc.status,
        timestamp: passDoc.actualOutAt.toISOString(),
        isLateReturn: passDoc.isLateReturn,
        lateByMinutes: passDoc.lateByMinutes,
        student: serializeGuardMaskedDto(passDoc, studentDoc).student,
      };
    }

    await syncLazyPassExpiriesAndOverdue({
      studentId: passDoc?.studentId,
      now,
    });
    await recordAuditEvent({
      actorId: guardOid,
      actorRole: 'SECURITY_GUARD',
      action: 'QR_INVALID_OR_EXPIRED_ATTEMPT',
      entityType: 'GatePass',
      entityId: claims.pid,
      hostelId: passDoc?.hostelId ?? null,
      metadata: { scanType: 'EXIT', gateId: input.gateId, reason: 'QR_EXP_ELAPSED' },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    throw new AppError(410, ERROR_CODES.PASS_EXPIRED, 'Departure QR credential has expired');
  }

  return executeAtomicGateMovement({
    passId: assertObjectId(claims.pid, 'passId'),
    scanType: input.scanType,
    expectedJti: claims.jti,
    gateId: input.gateId,
    idempotencyKey: input.idempotencyKey,
    guardId: guardOid,
    verificationMethod: 'QR_SCAN',
    meta,
  });
}

export async function manualVerifyByGuard(
  passId: string,
  input: {
    scanType: ScanType;
    gateId: string;
    reason: string;
    idempotencyKey: string;
    guardId: string;
  },
  meta: RequestMetaContext = {},
): Promise<VerifyScanResponseDto> {
  return executeAtomicGateMovement({
    passId: assertObjectId(passId, 'passId'),
    scanType: input.scanType,
    gateId: input.gateId,
    idempotencyKey: input.idempotencyKey,
    guardId: assertObjectId(input.guardId, 'guardId'),
    verificationMethod: 'MANUAL_FALLBACK',
    reason: input.reason,
    meta,
  });
}

export async function guardLookupByInstitutionalId(institutionalId: string) {
  const normalizedId = institutionalId.trim().toUpperCase();
  const student = await UserModel.findOne({
    institutionalId: normalizedId,
    role: 'STUDENT',
  })
    .select('fullName institutionalId profilePhotoUrl status emergencyContactPhone')
    .lean();

  if (!student) {
    throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Student not found for lookup identifier');
  }

  await syncLazyPassExpiriesAndOverdue({ studentId: student._id });

  const passes = await GatePassModel.find({
    studentId: student._id,
    status: { $in: ['APPROVED', 'CHECKED_OUT', 'OVERDUE'] },
  }).sort({ createdAt: -1 });

  const allocation = await StudentAllocationModel.findOne({
    studentId: student._id,
    isActive: true,
  }).lean();

  const hostel = allocation
    ? await HostelModel.findById(allocation.hostelId).select('name').lean()
    : null;

  return {
    student: {
      id: String(student._id),
      fullName: student.fullName,
      institutionalId: student.institutionalId,
      status: student.status,
      profilePhotoUrl: student.profilePhotoUrl,
      hostelCode: allocation?.hostelCode ?? null,
      hostelName: hostel?.name ?? null,
      blockCode: allocation?.blockCode ?? null,
      roomNumber: allocation?.roomNumber ?? null,
    },
    activePasses: passes.map((p) => serializeGuardMaskedDto(p, student)),
  };
}

export async function listGuardMovements(query: {
  page: number;
  limit: number;
  scanType?: ScanType;
  gateId?: string;
  hostelId?: string;
}) {
  await syncLazyPassExpiriesAndOverdue({});

  const filter: Record<string, unknown> = {
    status: { $in: ['CHECKED_OUT', 'OVERDUE', 'COMPLETED'] },
  };
  if (query.hostelId) {
    filter.hostelId = assertObjectId(query.hostelId, 'hostelId');
  }
  if (query.scanType === 'EXIT') {
    filter.actualOutAt = { $ne: null };
    if (query.gateId) filter.exitGate = query.gateId;
  } else if (query.scanType === 'ENTRY') {
    filter.actualInAt = { $ne: null };
    if (query.gateId) filter.entryGate = query.gateId;
  } else if (query.gateId) {
    filter.$or = [{ exitGate: query.gateId }, { entryGate: query.gateId }];
  }

  const skip = (query.page - 1) * query.limit;
  const [passes, total, outsideCount] = await Promise.all([
    GatePassModel.find(filter)
      .sort({ actualInAt: -1, actualOutAt: -1 })
      .skip(skip)
      .limit(query.limit),
    GatePassModel.countDocuments(filter),
    GatePassModel.countDocuments({ status: { $in: OUTSIDE_PASS_STATUSES } }),
  ]);

  const studentIds = [...new Set(passes.map((p) => p.studentId))];
  const students = await UserModel.find({ _id: { $in: studentIds } })
    .select('profilePhotoUrl emergencyContactPhone')
    .lean();
  const studentMap = new Map<string, Pick<IUser, 'profilePhotoUrl' | 'emergencyContactPhone'>>(
    students.map((s) => [String(s._id), s]),
  );

  return {
    items: passes.map((p) =>
      serializeGuardMaskedDto(p, studentMap.get(String(p.studentId)) ?? null),
    ),
    outsideCount,
    total,
    page: query.page,
    limit: query.limit,
  };
}
