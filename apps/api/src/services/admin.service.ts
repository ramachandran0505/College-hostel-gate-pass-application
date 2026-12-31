import {
  ERROR_CODES,
  type HostelGenderPolicy,
  type UserRole,
  type UserStatus,
} from '@chgps/shared';
import mongoose, { Types } from 'mongoose';
import { AppError } from '../middleware/errorHandler';
import {
  AuditLogModel,
  BlockModel,
  GatePassRuleModel,
  HostelModel,
  RefreshTokenModel,
  RoomModel,
  StudentAllocationModel,
  UserModel,
  WardenAssignmentModel,
} from '../models';
import { runInTransaction } from '../utils/dbTransaction';
import { hashPassword } from '../utils/password';
import { computeHostelOccupancy, deactivateRoom, updateRoomCapacity } from './allocation.service';
import { recordAuditEvent, sanitizeAuditMetadata } from './audit.service';

export interface RequestMetaContext {
  ipAddress?: string | null;
  userAgent?: string | null;
}

type SessionInvalidatedHook = (userId: string, reason: string) => Promise<void> | void;
let sessionInvalidatedHook: SessionInvalidatedHook | null = null;

export function registerSessionInvalidatedHook(hook: SessionInvalidatedHook | null): void {
  sessionInvalidatedHook = hook;
}

function assertObjectId(id: string, label: string): Types.ObjectId {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(400, ERROR_CODES.INVALID_OBJECT_ID, `Invalid ${label} identifier`);
  }
  return new Types.ObjectId(id);
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function serializeUserSummary(doc: {
  _id: Types.ObjectId;
  role: UserRole;
  fullName: string;
  email: string;
  institutionalId: string;
  phone: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  department?: string;
  status: UserStatus;
  mustChangePassword: boolean;
  lastLoginAt?: Date;
  deactivatedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: String(doc._id),
    role: doc.role,
    fullName: doc.fullName,
    email: doc.email,
    institutionalId: doc.institutionalId,
    phone: doc.phone,
    emergencyContactName: doc.emergencyContactName,
    emergencyContactPhone: doc.emergencyContactPhone,
    department: doc.department,
    status: doc.status,
    mustChangePassword: doc.mustChangePassword,
    lastLoginAt: doc.lastLoginAt?.toISOString() ?? null,
    deactivatedAt: doc.deactivatedAt?.toISOString() ?? null,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

export async function createHostel(
  input: {
    name: string;
    code: string;
    genderPolicy: HostelGenderPolicy;
    gateCount: number;
  },
  actorId: string,
  meta: RequestMetaContext = {},
) {
  const hostel = await HostelModel.create({
    name: input.name,
    code: input.code,
    genderPolicy: input.genderPolicy,
    gateCount: input.gateCount,
    isActive: true,
  });

  await recordAuditEvent({
    actorId,
    actorRole: 'ADMIN',
    action: 'HOSTEL_CREATED',
    entityType: 'Hostel',
    entityId: String(hostel._id),
    hostelId: hostel._id,
    metadata: { code: hostel.code, genderPolicy: hostel.genderPolicy },
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  return {
    id: String(hostel._id),
    name: hostel.name,
    code: hostel.code,
    genderPolicy: hostel.genderPolicy,
    gateCount: hostel.gateCount,
    isActive: hostel.isActive,
    createdAt: hostel.createdAt.toISOString(),
  };
}

export async function listHostels() {
  const hostels = await HostelModel.find().sort({ name: 1 }).lean();
  return Promise.all(
    hostels.map(async (hostel) => {
      const occupancy = await computeHostelOccupancy(String(hostel._id));
      return {
        id: String(hostel._id),
        name: hostel.name,
        code: hostel.code,
        genderPolicy: hostel.genderPolicy,
        gateCount: hostel.gateCount,
        isActive: hostel.isActive,
        occupancy,
      };
    }),
  );
}

export async function updateHostel(
  hostelId: string,
  input: {
    name?: string;
    code?: string;
    genderPolicy?: HostelGenderPolicy;
    gateCount?: number;
    isActive?: boolean;
  },
  actorId: string,
  meta: RequestMetaContext = {},
) {
  const hostelOid = assertObjectId(hostelId, 'hostelId');

  const updated = await runInTransaction(async (session) => {
    const existing = await HostelModel.findById(hostelOid).session(session);
    if (!existing) {
      throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Hostel not found');
    }

    if (input.isActive === false) {
      const hasActiveAllocation = await StudentAllocationModel.exists({
        hostelId: hostelOid,
        isActive: true,
      }).session(session);
      const hasOccupiedRoom = await RoomModel.exists({
        hostelId: hostelOid,
        currentOccupancy: { $gt: 0 },
      }).session(session);
      if (hasActiveAllocation || hasOccupiedRoom) {
        throw new AppError(
          409,
          ERROR_CODES.DEACTIVATION_BLOCKED,
          'Cannot deactivate a hostel with active allocations or occupied rooms',
        );
      }
    }

    const $set: Record<string, unknown> = {};
    if (input.name !== undefined) $set.name = input.name;
    if (input.code !== undefined) $set.code = input.code;
    if (input.genderPolicy !== undefined) $set.genderPolicy = input.genderPolicy;
    if (input.gateCount !== undefined) $set.gateCount = input.gateCount;
    if (input.isActive !== undefined) {
      $set.isActive = input.isActive;
      $set.deactivatedAt = input.isActive ? null : new Date();
    }

    const next = await HostelModel.findByIdAndUpdate(
      hostelOid,
      { $set },
      { returnDocument: 'after', runValidators: true, session },
    );

    if (!next) {
      throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Hostel not found');
    }

    await recordAuditEvent({
      actorId,
      actorRole: 'ADMIN',
      action: 'HOSTEL_UPDATED',
      entityType: 'Hostel',
      entityId: String(next._id),
      hostelId: next._id,
      metadata: { updatedFields: Object.keys($set) },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      session,
    });

    return next;
  });

  return {
    id: String(updated._id),
    name: updated.name,
    code: updated.code,
    genderPolicy: updated.genderPolicy,
    gateCount: updated.gateCount,
    isActive: updated.isActive,
  };
}

export async function createBlock(
  hostelId: string,
  input: { name: string; code: string; floors: number },
  actorId: string,
  meta: RequestMetaContext = {},
) {
  const hostelOid = assertObjectId(hostelId, 'hostelId');
  const hostel = await HostelModel.findById(hostelOid);
  if (!hostel || !hostel.isActive) {
    throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Active hostel not found');
  }

  const block = await BlockModel.create({
    hostelId: hostel._id,
    name: input.name,
    code: input.code,
    floors: input.floors,
    isActive: true,
  });

  await recordAuditEvent({
    actorId,
    actorRole: 'ADMIN',
    action: 'BLOCK_CREATED',
    entityType: 'Block',
    entityId: String(block._id),
    hostelId: hostel._id,
    metadata: { hostelCode: hostel.code, blockCode: block.code },
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  return {
    id: String(block._id),
    hostelId: String(block.hostelId),
    name: block.name,
    code: block.code,
    floors: block.floors,
    isActive: block.isActive,
  };
}

export async function listBlocksByHostel(hostelId: string) {
  const hostelOid = assertObjectId(hostelId, 'hostelId');
  const hostel = await HostelModel.findById(hostelOid).lean();
  if (!hostel) {
    throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Hostel not found');
  }
  const blocks = await BlockModel.find({ hostelId: hostelOid }).sort({ code: 1 }).lean();
  return blocks.map((b) => ({
    id: String(b._id),
    hostelId: String(b.hostelId),
    name: b.name,
    code: b.code,
    floors: b.floors,
    isActive: b.isActive,
  }));
}

export async function updateBlock(
  blockId: string,
  input: { name?: string; code?: string; floors?: number; isActive?: boolean },
  actorId: string,
  meta: RequestMetaContext = {},
) {
  const blockOid = assertObjectId(blockId, 'blockId');

  const updated = await runInTransaction(async (session) => {
    const existing = await BlockModel.findById(blockOid).session(session);
    if (!existing) {
      throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Block not found');
    }

    if (input.isActive === false) {
      const hasOccupied = await RoomModel.exists({
        blockId: blockOid,
        currentOccupancy: { $gt: 0 },
      }).session(session);
      if (hasOccupied) {
        throw new AppError(
          409,
          ERROR_CODES.DEACTIVATION_BLOCKED,
          'Cannot deactivate a block containing occupied rooms',
        );
      }
    }

    const $set: Record<string, unknown> = {};
    if (input.name !== undefined) $set.name = input.name;
    if (input.code !== undefined) $set.code = input.code;
    if (input.floors !== undefined) $set.floors = input.floors;
    if (input.isActive !== undefined) {
      $set.isActive = input.isActive;
      $set.deactivatedAt = input.isActive ? null : new Date();
    }

    const next = await BlockModel.findByIdAndUpdate(
      blockOid,
      { $set },
      { returnDocument: 'after', runValidators: true, session },
    );

    if (!next) {
      throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Block not found');
    }

    await recordAuditEvent({
      actorId,
      actorRole: 'ADMIN',
      action: 'BLOCK_UPDATED',
      entityType: 'Block',
      entityId: String(next._id),
      hostelId: next.hostelId,
      metadata: { updatedFields: Object.keys($set) },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      session,
    });

    return next;
  });

  return {
    id: String(updated._id),
    hostelId: String(updated.hostelId),
    name: updated.name,
    code: updated.code,
    floors: updated.floors,
    isActive: updated.isActive,
  };
}

export async function createRoom(
  blockId: string,
  input: { roomNumber: string; floor: number; capacity: number },
  actorId: string,
  meta: RequestMetaContext = {},
) {
  const blockOid = assertObjectId(blockId, 'blockId');
  const block = await BlockModel.findById(blockOid);
  if (!block || !block.isActive) {
    throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Active block not found');
  }
  if (input.floor > block.floors) {
    throw new AppError(
      422,
      ERROR_CODES.VALIDATION_ERROR,
      `Room floor (${input.floor}) exceeds block floors (${block.floors})`,
    );
  }

  const room = await RoomModel.create({
    hostelId: block.hostelId,
    blockId: block._id,
    roomNumber: input.roomNumber,
    floor: input.floor,
    capacity: input.capacity,
    currentOccupancy: 0,
    isActive: true,
  });

  await recordAuditEvent({
    actorId,
    actorRole: 'ADMIN',
    action: 'ROOM_CREATED',
    entityType: 'Room',
    entityId: String(room._id),
    hostelId: room.hostelId,
    metadata: { roomNumber: room.roomNumber, capacity: room.capacity },
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  return {
    id: String(room._id),
    hostelId: String(room.hostelId),
    blockId: String(room.blockId),
    roomNumber: room.roomNumber,
    floor: room.floor,
    capacity: room.capacity,
    currentOccupancy: room.currentOccupancy,
    isActive: room.isActive,
  };
}

export async function listRoomsByBlock(blockId: string) {
  const blockOid = assertObjectId(blockId, 'blockId');
  const block = await BlockModel.findById(blockOid).lean();
  if (!block) {
    throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Block not found');
  }
  const rooms = await RoomModel.find({ blockId: blockOid }).sort({ roomNumber: 1 }).lean();
  return rooms.map((r) => ({
    id: String(r._id),
    hostelId: String(r.hostelId),
    blockId: String(r.blockId),
    roomNumber: r.roomNumber,
    floor: r.floor,
    capacity: r.capacity,
    currentOccupancy: r.currentOccupancy,
    isActive: r.isActive,
  }));
}

export async function updateRoom(
  roomId: string,
  input: { roomNumber?: string; floor?: number; capacity?: number; isActive?: boolean },
  actorId: string,
  meta: RequestMetaContext = {},
) {
  const roomOid = assertObjectId(roomId, 'roomId');

  if (input.capacity !== undefined) {
    await updateRoomCapacity(roomId, input.capacity);
  }
  if (input.isActive === false) {
    await deactivateRoom(roomId);
  }

  const $set: Record<string, unknown> = {};
  if (input.roomNumber !== undefined) $set.roomNumber = input.roomNumber;
  if (input.floor !== undefined) $set.floor = input.floor;
  if (input.isActive === true) {
    $set.isActive = true;
    $set.deactivatedAt = null;
  }

  const updated =
    Object.keys($set).length > 0
      ? await RoomModel.findByIdAndUpdate(
          roomOid,
          { $set },
          { returnDocument: 'after', runValidators: true },
        )
      : await RoomModel.findById(roomOid);

  if (!updated) {
    throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Room not found');
  }

  await recordAuditEvent({
    actorId,
    actorRole: 'ADMIN',
    action: 'ROOM_UPDATED',
    entityType: 'Room',
    entityId: String(updated._id),
    hostelId: updated.hostelId,
    metadata: { updatedFields: Object.keys(input) },
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  return {
    id: String(updated._id),
    hostelId: String(updated.hostelId),
    blockId: String(updated.blockId),
    roomNumber: updated.roomNumber,
    floor: updated.floor,
    capacity: updated.capacity,
    currentOccupancy: updated.currentOccupancy,
    isActive: updated.isActive,
  };
}

export async function createUserByAdmin(
  input: {
    role: UserRole;
    fullName: string;
    email: string;
    institutionalId: string;
    phone: string;
    emergencyContactName?: string;
    emergencyContactPhone?: string;
    department?: string;
    password: string;
    mustChangePassword: boolean;
    status: UserStatus;
  },
  actorId: string,
  meta: RequestMetaContext = {},
) {
  const passwordHash = await hashPassword(input.password);
  const created = await UserModel.create({
    role: input.role,
    fullName: input.fullName,
    email: input.email,
    institutionalId: input.institutionalId,
    phone: input.phone,
    emergencyContactName: input.emergencyContactName,
    emergencyContactPhone: input.emergencyContactPhone,
    department: input.department,
    passwordHash,
    mustChangePassword: input.mustChangePassword,
    status: input.status,
  });

  await recordAuditEvent({
    actorId,
    actorRole: 'ADMIN',
    action: 'USER_CREATED',
    entityType: 'User',
    entityId: String(created._id),
    metadata: { role: created.role, institutionalId: created.institutionalId },
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  return serializeUserSummary(created);
}

export async function listUsersByAdmin(query: {
  page: number;
  limit: number;
  role?: UserRole;
  status?: UserStatus;
  query?: string;
}) {
  const filter: Record<string, unknown> = {};
  if (query.role) filter.role = query.role;
  if (query.status) filter.status = query.status;
  if (query.query) {
    const pattern = new RegExp(escapeRegex(query.query), 'i');
    filter.$or = [{ fullName: pattern }, { email: pattern }, { institutionalId: pattern }];
  }

  const skip = (query.page - 1) * query.limit;
  const [items, total] = await Promise.all([
    UserModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(query.limit).lean(),
    UserModel.countDocuments(filter),
  ]);

  return {
    items: items.map((doc) => serializeUserSummary(doc)),
    total,
    page: query.page,
    limit: query.limit,
  };
}

export async function updateUserByAdmin(
  targetUserId: string,
  input: {
    fullName?: string;
    phone?: string;
    emergencyContactName?: string;
    emergencyContactPhone?: string;
    department?: string;
    status?: UserStatus;
    role?: UserRole;
    mustChangePassword?: boolean;
  },
  actorId: string,
  meta: RequestMetaContext = {},
) {
  const targetOid = assertObjectId(targetUserId, 'userId');
  const now = new Date();
  let sessionRevokedReason: string | null = null;

  const updated = await runInTransaction(async (session) => {
    const existing = await UserModel.findById(targetOid).session(session);
    if (!existing) {
      throw new AppError(404, ERROR_CODES.NOT_FOUND, 'User not found');
    }

    const nextRole = input.role ?? existing.role;
    const nextStatus = input.status ?? existing.status;

    if (
      existing.role === 'ADMIN' &&
      existing.status === 'ACTIVE' &&
      (nextRole !== 'ADMIN' || nextStatus !== 'ACTIVE')
    ) {
      const otherActiveAdmins = await UserModel.countDocuments({
        _id: { $ne: existing._id },
        role: 'ADMIN',
        status: 'ACTIVE',
      }).session(session);

      if (otherActiveAdmins === 0) {
        throw new AppError(
          409,
          ERROR_CODES.LAST_ADMIN_LOCKOUT,
          'Cannot suspend, deactivate, or demote the last active ADMIN account',
        );
      }
    }

    if (nextRole === 'STUDENT') {
      const nextEcName = input.emergencyContactName ?? existing.emergencyContactName;
      const nextEcPhone = input.emergencyContactPhone ?? existing.emergencyContactPhone;
      if (!nextEcName || !nextEcPhone) {
        throw new AppError(
          422,
          ERROR_CODES.VALIDATION_ERROR,
          'STUDENT role requires emergencyContactName and emergencyContactPhone',
        );
      }
    }

    const $set: Record<string, unknown> = {};
    if (input.fullName !== undefined) $set.fullName = input.fullName;
    if (input.phone !== undefined) $set.phone = input.phone;
    if (input.emergencyContactName !== undefined)
      $set.emergencyContactName = input.emergencyContactName;
    if (input.emergencyContactPhone !== undefined)
      $set.emergencyContactPhone = input.emergencyContactPhone;
    if (input.department !== undefined) $set.department = input.department;
    if (input.mustChangePassword !== undefined) $set.mustChangePassword = input.mustChangePassword;
    if (input.role !== undefined) $set.role = input.role;
    if (input.status !== undefined) {
      $set.status = input.status;
      $set.deactivatedAt = input.status !== 'ACTIVE' ? now : null;
    }

    const requiresSessionRevocation =
      (input.status !== undefined && input.status !== 'ACTIVE') ||
      (input.role !== undefined && input.role !== existing.role);

    const updateQuery: Record<string, unknown> = { $set };
    if (requiresSessionRevocation) {
      updateQuery.$inc = { tokenVersion: 1 };
    }

    const next = await UserModel.findByIdAndUpdate(targetOid, updateQuery, {
      returnDocument: 'after',
      runValidators: true,
      session,
    });
    if (!next) {
      throw new AppError(404, ERROR_CODES.NOT_FOUND, 'User not found');
    }

    if (requiresSessionRevocation) {
      sessionRevokedReason =
        input.status !== undefined && input.status !== 'ACTIVE'
          ? 'USER_DEACTIVATED'
          : 'ROLE_CHANGED';
      await RefreshTokenModel.updateMany(
        { userId: next._id, revokedAt: null },
        { $set: { revokedAt: now, revokedReason: sessionRevokedReason } },
        { session: session ?? undefined },
      );
    }

    await recordAuditEvent({
      actorId,
      actorRole: 'ADMIN',
      action: input.status !== undefined ? 'USER_STATUS_CHANGED' : 'USER_UPDATED',
      entityType: 'User',
      entityId: String(next._id),
      metadata: { updatedFields: Object.keys($set), status: next.status, role: next.role },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      session,
    });

    return next;
  });

  if (sessionRevokedReason && sessionInvalidatedHook) {
    await sessionInvalidatedHook(String(updated._id), sessionRevokedReason);
  }

  return serializeUserSummary(updated);
}

export async function getGatePassRule(hostelId?: string) {
  const hostelOid = hostelId ? assertObjectId(hostelId, 'hostelId') : null;
  const specific = await GatePassRuleModel.findOne({ hostelId: hostelOid }).lean();
  if (specific) {
    return specific;
  }
  if (hostelOid) {
    const globalRule = await GatePassRuleModel.findOne({ hostelId: null }).lean();
    if (globalRule) {
      return globalRule;
    }
  }
  return {
    hostelId: hostelOid,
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

export async function upsertGatePassRule(
  input: {
    hostelId: string | null;
    curfewStartTime: string;
    curfewEndTime: string;
    maxOutingHours: number;
    maxLeaveDays: number;
    maxActivePassesPerStudent: number;
    exitGraceMinutes: number;
    returnGraceMinutes: number;
    allowStudentEmergencyBypassCurfew: boolean;
    blackoutDates: Array<{ startDate: string; endDate: string; reason: string }>;
  },
  actorId: string,
  meta: RequestMetaContext = {},
) {
  const hostelOid = input.hostelId ? assertObjectId(input.hostelId, 'hostelId') : null;
  if (hostelOid) {
    const hostel = await HostelModel.findById(hostelOid);
    if (!hostel || !hostel.isActive) {
      throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Active hostel not found for rule target');
    }
  }

  const rule = await GatePassRuleModel.findOneAndUpdate(
    { hostelId: hostelOid },
    {
      $set: {
        hostelId: hostelOid,
        curfewStartTime: input.curfewStartTime,
        curfewEndTime: input.curfewEndTime,
        maxOutingHours: input.maxOutingHours,
        maxLeaveDays: input.maxLeaveDays,
        maxActivePassesPerStudent: input.maxActivePassesPerStudent,
        exitGraceMinutes: input.exitGraceMinutes,
        returnGraceMinutes: input.returnGraceMinutes,
        allowStudentEmergencyBypassCurfew: input.allowStudentEmergencyBypassCurfew,
        blackoutDates: input.blackoutDates.map((item) => ({
          startDate: new Date(item.startDate),
          endDate: new Date(item.endDate),
          reason: item.reason,
        })),
        updatedBy: assertObjectId(actorId, 'actorId'),
      },
    },
    { upsert: true, returnDocument: 'after', runValidators: true },
  );

  await recordAuditEvent({
    actorId,
    actorRole: 'ADMIN',
    action: 'RULE_UPDATED',
    entityType: 'GatePassRule',
    entityId: String(rule._id),
    hostelId: hostelOid,
    metadata: {
      curfewStartTime: rule.curfewStartTime,
      curfewEndTime: rule.curfewEndTime,
      blackoutCount: rule.blackoutDates.length,
    },
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  return rule;
}

export async function getAdminReportSummary(query: {
  hostelId?: string;
  from?: string;
  to?: string;
}) {
  const hostelOid = query.hostelId ? assertObjectId(query.hostelId, 'hostelId') : null;
  const hostelMatch = hostelOid ? { _id: hostelOid } : {};
  const hostels = await HostelModel.find(hostelMatch).lean();
  const occupancyByHostel = await Promise.all(
    hostels.map(async (hostel) => ({
      hostelCode: hostel.code,
      hostelName: hostel.name,
      ...(await computeHostelOccupancy(String(hostel._id))),
    })),
  );

  const [roleCounts, totalAllocations] = await Promise.all([
    UserModel.aggregate<{ _id: UserRole; count: number }>([
      { $match: { status: 'ACTIVE' } },
      { $group: { _id: '$role', count: { $sum: 1 } } },
    ]),
    StudentAllocationModel.countDocuments({
      isActive: true,
      ...(hostelOid ? { hostelId: hostelOid } : {}),
    }),
  ]);

  let passesByStatus: Record<string, number> = {};
  let passesByType: Record<string, number> = {};
  let lateReturnCount = 0;

  const gatePassModel = mongoose.models.GatePass;
  if (gatePassModel) {
    const passMatch: Record<string, unknown> = {};
    if (hostelOid) passMatch.hostelId = hostelOid;
    if (query.from || query.to) {
      const createdAt: Record<string, Date> = {};
      if (query.from) createdAt.$gte = new Date(query.from);
      if (query.to) createdAt.$lte = new Date(query.to);
      passMatch.createdAt = createdAt;
    }

    const [statusAgg, typeAgg, lateCount] = await Promise.all([
      gatePassModel.aggregate<{ _id: string; count: number }>([
        { $match: passMatch },
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]),
      gatePassModel.aggregate<{ _id: string; count: number }>([
        { $match: passMatch },
        { $group: { _id: '$passType', count: { $sum: 1 } } },
      ]),
      gatePassModel.countDocuments({ ...passMatch, isLateReturn: true }),
    ]);

    passesByStatus = Object.fromEntries(statusAgg.map((r) => [r._id, r.count]));
    passesByType = Object.fromEntries(typeAgg.map((r) => [r._id, r.count]));
    lateReturnCount = lateCount;
  }

  return {
    activeUsersByRole: Object.fromEntries(roleCounts.map((r) => [r._id, r.count])),
    activeStudentAllocations: totalAllocations,
    occupancyByHostel,
    passesByStatus,
    passesByType,
    lateReturnCount,
  };
}

export async function queryAuditLogs(query: {
  page: number;
  limit: number;
  action?: string;
  actorId?: string;
  hostelId?: string;
  entityType?: string;
  from?: string;
  to?: string;
}) {
  const filter: Record<string, unknown> = {};
  if (query.action) filter.action = query.action;
  if (query.actorId) filter.actorId = assertObjectId(query.actorId, 'actorId');
  if (query.hostelId) filter.hostelId = assertObjectId(query.hostelId, 'hostelId');
  if (query.entityType) filter.entityType = query.entityType;
  if (query.from || query.to) {
    const createdAt: Record<string, Date> = {};
    if (query.from) createdAt.$gte = new Date(query.from);
    if (query.to) createdAt.$lte = new Date(query.to);
    filter.createdAt = createdAt;
  }

  const skip = (query.page - 1) * query.limit;
  const [items, total] = await Promise.all([
    AuditLogModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(query.limit).lean(),
    AuditLogModel.countDocuments(filter),
  ]);

  return {
    items: items.map((entry) => ({
      id: String(entry._id),
      actorId: entry.actorId ? String(entry.actorId) : null,
      actorRole: entry.actorRole ?? null,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      hostelId: entry.hostelId ? String(entry.hostelId) : null,
      metadata: sanitizeAuditMetadata(
        (entry.metadata as Record<string, unknown> | undefined) ?? {},
      ),
      ipAddress: entry.ipAddress ?? null,
      createdAt: entry.createdAt.toISOString(),
    })),
    total,
    page: query.page,
    limit: query.limit,
  };
}

export async function listWardenAssignments(hostelId?: string) {
  const filter: Record<string, unknown> = { isActive: true };
  if (hostelId) {
    filter.hostelId = assertObjectId(hostelId, 'hostelId');
  }
  const items = await WardenAssignmentModel.find(filter).sort({ assignedAt: -1 }).lean();
  return items.map((a) => ({
    id: String(a._id),
    wardenId: String(a.wardenId),
    hostelId: String(a.hostelId),
    hostelCode: a.hostelCode,
    isPrimary: a.isPrimary,
    isActive: a.isActive,
    assignedAt: a.assignedAt.toISOString(),
  }));
}

export async function listAllocationsByAdmin(query: {
  page: number;
  limit: number;
  hostelId?: string;
  studentId?: string;
  activeOnly?: boolean;
}) {
  const filter: Record<string, unknown> = {};
  if (query.hostelId) filter.hostelId = assertObjectId(query.hostelId, 'hostelId');
  if (query.studentId) filter.studentId = assertObjectId(query.studentId, 'studentId');
  if (query.activeOnly) filter.isActive = true;

  const skip = (query.page - 1) * query.limit;
  const [items, total] = await Promise.all([
    StudentAllocationModel.find(filter)
      .sort({ allocatedAt: -1 })
      .skip(skip)
      .limit(query.limit)
      .lean(),
    StudentAllocationModel.countDocuments(filter),
  ]);

  const studentIds = [...new Set(items.map((a) => a.studentId))];
  const students = await UserModel.find({ _id: { $in: studentIds } })
    .select('fullName institutionalId email')
    .lean();
  const studentMap = new Map(students.map((s) => [String(s._id), s]));

  return {
    items: items.map((a) => {
      const stu = studentMap.get(String(a.studentId));
      return {
        id: String(a._id),
        studentId: String(a.studentId),
        studentName: stu?.fullName ?? a.studentRollNumber,
        studentRollNumber: a.studentRollNumber,
        hostelId: String(a.hostelId),
        hostelCode: a.hostelCode,
        blockId: String(a.blockId),
        blockCode: a.blockCode,
        roomId: String(a.roomId),
        roomNumber: a.roomNumber,
        isActive: a.isActive,
        allocatedAt: a.allocatedAt.toISOString(),
        releasedAt: a.releasedAt?.toISOString() ?? null,
      };
    }),
    total,
    page: query.page,
    limit: query.limit,
  };
}
