import {
  ERROR_CODES,
  type AuthLoginResponseDto,
  type AuthTokenPairDto,
  type AuthUserDto,
  type UserStatus,
} from '@chgps/shared';
import crypto from 'crypto';
import { env } from '../config/env';
import { AppError } from '../middleware/errorHandler';
import {
  HostelModel,
  RefreshTokenModel,
  StudentAllocationModel,
  UserModel,
  WardenAssignmentModel,
  type IUser,
} from '../models';
import { generateRefreshToken, hashRefreshToken, signAccessToken } from '../utils/jwt';
import { hashPassword, verifyPassword } from '../utils/password';
import { recordAuditEvent } from './audit.service';

// Precomputed Argon2id hash of an unguessable random string for timing-safe dummy verification
let dummyHashPromise: Promise<string> | null = null;
function getDummyHash(): Promise<string> {
  if (!dummyHashPromise) {
    dummyHashPromise = hashPassword(crypto.randomBytes(32).toString('hex'));
  }
  return dummyHashPromise;
}

export interface RequestMetadata {
  ipAddress?: string | null;
  userAgent?: string | null;
}

type AuthSessionInvalidatedHook = (userId: string, reason: string) => Promise<void> | void;
let authSessionInvalidatedHook: AuthSessionInvalidatedHook | null = null;

export function registerAuthSessionInvalidatedHook(hook: AuthSessionInvalidatedHook | null): void {
  authSessionInvalidatedHook = hook;
}

async function buildAuthUserDto(user: IUser): Promise<AuthUserDto> {
  const base: AuthUserDto = {
    id: String(user._id),
    role: user.role,
    fullName: user.fullName,
    email: user.email,
    institutionalId: user.institutionalId,
    phone: user.phone,
    department: user.department,
    status: user.status,
    mustChangePassword: user.mustChangePassword,
    lastLoginAt: user.lastLoginAt ? user.lastLoginAt.toISOString() : undefined,
  };

  if (user.role === 'STUDENT') {
    const allocation = await StudentAllocationModel.findOne({
      studentId: user._id,
      isActive: true,
    }).lean();
    if (allocation) {
      const hostel = await HostelModel.findById(allocation.hostelId).select('name').lean();
      base.activeAllocation = {
        allocationId: String(allocation._id),
        hostelId: String(allocation.hostelId),
        hostelCode: allocation.hostelCode,
        hostelName: hostel?.name ?? allocation.hostelCode,
        blockId: String(allocation.blockId),
        blockCode: allocation.blockCode,
        roomId: String(allocation.roomId),
        roomNumber: allocation.roomNumber,
        allocatedAt: allocation.allocatedAt.toISOString(),
      };
    } else {
      base.activeAllocation = null;
    }
  }

  if (user.role === 'WARDEN') {
    const assignments = await WardenAssignmentModel.find({
      wardenId: user._id,
      isActive: true,
    }).lean();
    const hostelIds = assignments.map((a) => a.hostelId);
    const hostels = await HostelModel.find({ _id: { $in: hostelIds } })
      .select('name')
      .lean();
    const nameMap = new Map(hostels.map((h) => [String(h._id), h.name]));

    base.assignedHostels = assignments.map((a) => ({
      assignmentId: String(a._id),
      hostelId: String(a.hostelId),
      hostelCode: a.hostelCode,
      hostelName: nameMap.get(String(a.hostelId)) ?? a.hostelCode,
      isPrimary: a.isPrimary,
    }));
  }

  return base;
}

async function issueSessionTokens(input: {
  user: IUser;
  deviceId: string;
  familyId?: string;
}): Promise<AuthTokenPairDto> {
  const accessToken = signAccessToken({
    userId: String(input.user._id),
    role: input.user.role,
    tokenVersion: input.user.tokenVersion,
  });

  const refreshToken = generateRefreshToken();
  const tokenHash = hashRefreshToken(refreshToken);
  const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);

  await RefreshTokenModel.create({
    userId: input.user._id,
    tokenHash,
    familyId: input.familyId ?? crypto.randomUUID(),
    deviceId: input.deviceId,
    expiresAt,
  });

  return {
    accessToken,
    refreshToken,
    expiresInSeconds: env.JWT_ACCESS_TTL_SECONDS,
  };
}

export async function loginUser(
  input: { identifier: string; password: string; deviceId: string },
  meta: RequestMetadata = {},
): Promise<AuthLoginResponseDto> {
  const trimmed = input.identifier.trim();
  const normalizedEmail = trimmed.toLowerCase();
  const normalizedId = trimmed.toUpperCase();

  const user = await UserModel.findOne({
    $or: [{ email: normalizedEmail }, { institutionalId: normalizedId }],
  }).select('+passwordHash');

  if (!user) {
    await verifyPassword(await getDummyHash(), input.password);
    await recordAuditEvent({
      action: 'AUTH_LOGIN_FAILED',
      entityType: 'User',
      entityId: normalizedId,
      metadata: { reason: 'UNKNOWN_IDENTIFIER' },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    throw new AppError(401, ERROR_CODES.INVALID_CREDENTIALS, 'Invalid credentials');
  }

  const passwordValid = await verifyPassword(user.passwordHash, input.password);
  if (!passwordValid || user.status !== 'ACTIVE') {
    await recordAuditEvent({
      actorId: user._id,
      actorRole: user.role,
      action: 'AUTH_LOGIN_FAILED',
      entityType: 'User',
      entityId: String(user._id),
      metadata: { reason: !passwordValid ? 'INVALID_PASSWORD' : 'USER_INACTIVE' },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    throw new AppError(401, ERROR_CODES.INVALID_CREDENTIALS, 'Invalid credentials');
  }

  user.lastLoginAt = new Date();
  await user.save();

  const tokens = await issueSessionTokens({ user, deviceId: input.deviceId });
  const userDto = await buildAuthUserDto(user);

  await recordAuditEvent({
    actorId: user._id,
    actorRole: user.role,
    action: 'AUTH_LOGIN_SUCCESS',
    entityType: 'User',
    entityId: String(user._id),
    metadata: { deviceId: input.deviceId, mustChangePassword: user.mustChangePassword },
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  return {
    user: userDto,
    ...tokens,
  };
}

export async function refreshAuthSession(
  input: { refreshToken: string; deviceId: string },
  meta: RequestMetadata = {},
): Promise<AuthLoginResponseDto> {
  const tokenHash = hashRefreshToken(input.refreshToken);
  const now = new Date();

  const nextRefreshToken = generateRefreshToken();
  const nextTokenHash = hashRefreshToken(nextRefreshToken);

  const consumed = await RefreshTokenModel.findOneAndUpdate(
    {
      tokenHash,
      revokedAt: null,
      expiresAt: { $gt: now },
    },
    {
      $set: {
        revokedAt: now,
        revokedReason: 'ROTATED',
        replacedByTokenHash: nextTokenHash,
      },
    },
    { returnDocument: 'before' },
  ).select('+tokenHash');

  if (!consumed) {
    const existing = await RefreshTokenModel.findOne({ tokenHash }).select('+tokenHash');
    if (existing) {
      if (existing.revokedReason === 'ROTATED' || existing.revokedReason === 'REUSE_DETECTED') {
        await RefreshTokenModel.updateMany(
          { familyId: existing.familyId },
          { $set: { revokedAt: now, revokedReason: 'REUSE_DETECTED' } },
        );
        await recordAuditEvent({
          actorId: existing.userId,
          action: 'TOKEN_REUSE_DETECTED',
          entityType: 'RefreshTokenFamily',
          entityId: existing.familyId,
          metadata: { deviceId: input.deviceId },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });
        throw new AppError(
          401,
          ERROR_CODES.REFRESH_TOKEN_REUSED,
          'Refresh token reuse detected; session family revoked',
        );
      }

      if (existing.revokedReason === 'USER_DEACTIVATED') {
        throw new AppError(403, ERROR_CODES.USER_INACTIVE, 'User account is suspended or inactive');
      }
    }

    throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Invalid or expired refresh token');
  }

  if (consumed.deviceId !== input.deviceId) {
    await RefreshTokenModel.updateMany(
      { familyId: consumed.familyId },
      { $set: { revokedAt: now, revokedReason: 'REUSE_DETECTED' } },
    );
    await recordAuditEvent({
      actorId: consumed.userId,
      action: 'TOKEN_REUSE_DETECTED',
      entityType: 'RefreshTokenFamily',
      entityId: consumed.familyId,
      metadata: { reason: 'DEVICE_MISMATCH' },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    throw new AppError(
      401,
      ERROR_CODES.REFRESH_TOKEN_REUSED,
      'Refresh token device mismatch; session family revoked',
    );
  }

  const user = await UserModel.findById(consumed.userId);
  if (!user) {
    throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'User account not found');
  }
  if (user.status !== 'ACTIVE') {
    await RefreshTokenModel.updateMany(
      { userId: user._id, revokedAt: null },
      { $set: { revokedAt: now, revokedReason: 'USER_DEACTIVATED' } },
    );
    throw new AppError(403, ERROR_CODES.USER_INACTIVE, 'User account is suspended or inactive');
  }

  const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);
  await RefreshTokenModel.create({
    userId: user._id,
    tokenHash: nextTokenHash,
    familyId: consumed.familyId,
    deviceId: consumed.deviceId,
    expiresAt,
  });

  // Re-check whether a concurrent replay/reuse revoked this family while creating the successor token.
  const familyCompromised = await RefreshTokenModel.exists({
    familyId: consumed.familyId,
    revokedReason: 'REUSE_DETECTED',
  });
  if (familyCompromised) {
    await RefreshTokenModel.updateOne(
      { tokenHash: nextTokenHash },
      { $set: { revokedAt: new Date(), revokedReason: 'REUSE_DETECTED' } },
    );
    throw new AppError(
      401,
      ERROR_CODES.REFRESH_TOKEN_REUSED,
      'Refresh token reuse detected; session family revoked',
    );
  }

  const accessToken = signAccessToken({
    userId: String(user._id),
    role: user.role,
    tokenVersion: user.tokenVersion,
  });

  return {
    user: await buildAuthUserDto(user),
    accessToken,
    refreshToken: nextRefreshToken,
    expiresInSeconds: env.JWT_ACCESS_TTL_SECONDS,
  };
}

export async function logoutSession(
  input: { userId: string; role: string; refreshToken: string },
  meta: RequestMetadata = {},
): Promise<void> {
  const tokenHash = hashRefreshToken(input.refreshToken);
  await RefreshTokenModel.updateOne(
    { userId: input.userId, tokenHash, revokedAt: null },
    { $set: { revokedAt: new Date(), revokedReason: 'LOGOUT' } },
  );

  await recordAuditEvent({
    actorId: input.userId,
    actorRole: input.role,
    action: 'AUTH_LOGOUT',
    entityType: 'User',
    entityId: input.userId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });
}

export async function logoutAllSessions(
  input: { userId: string; role: string },
  meta: RequestMetadata = {},
): Promise<void> {
  const now = new Date();
  await Promise.all([
    UserModel.updateOne({ _id: input.userId }, { $inc: { tokenVersion: 1 } }),
    RefreshTokenModel.updateMany(
      { userId: input.userId, revokedAt: null },
      { $set: { revokedAt: now, revokedReason: 'LOGOUT_ALL' } },
    ),
  ]);

  await recordAuditEvent({
    actorId: input.userId,
    actorRole: input.role,
    action: 'AUTH_LOGOUT_ALL',
    entityType: 'User',
    entityId: input.userId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  if (authSessionInvalidatedHook) {
    await authSessionInvalidatedHook(input.userId, 'LOGOUT_ALL');
  }
}

export async function changePassword(
  input: {
    userId: string;
    currentPassword: string;
    newPassword: string;
    deviceId?: string;
  },
  meta: RequestMetadata = {},
): Promise<AuthLoginResponseDto> {
  const user = await UserModel.findById(input.userId).select('+passwordHash');
  if (!user || user.status !== 'ACTIVE') {
    throw new AppError(403, ERROR_CODES.USER_INACTIVE, 'Active user not found');
  }

  const valid = await verifyPassword(user.passwordHash, input.currentPassword);
  if (!valid) {
    throw new AppError(401, ERROR_CODES.INVALID_CREDENTIALS, 'Current password is incorrect');
  }

  const now = new Date();
  user.passwordHash = await hashPassword(input.newPassword);
  user.mustChangePassword = false;
  user.tokenVersion += 1;
  await user.save();

  await RefreshTokenModel.updateMany(
    { userId: user._id, revokedAt: null },
    { $set: { revokedAt: now, revokedReason: 'PASSWORD_CHANGED' } },
  );

  const tokens = await issueSessionTokens({
    user,
    deviceId: input.deviceId ?? 'password-change-session',
  });

  await recordAuditEvent({
    actorId: user._id,
    actorRole: user.role,
    action: 'AUTH_PASSWORD_CHANGED',
    entityType: 'User',
    entityId: String(user._id),
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  if (authSessionInvalidatedHook) {
    await authSessionInvalidatedHook(String(user._id), 'PASSWORD_CHANGED');
  }

  return {
    user: await buildAuthUserDto(user),
    ...tokens,
  };
}

export async function getCurrentUserProfile(userId: string): Promise<AuthUserDto> {
  const user = await UserModel.findById(userId);
  if (!user) {
    throw new AppError(404, ERROR_CODES.NOT_FOUND, 'User not found');
  }
  return buildAuthUserDto(user);
}

export async function updateUserAccountStatus(
  input: {
    targetUserId: string;
    status: UserStatus;
    actorId: string;
    actorRole: string;
  },
  meta: RequestMetadata = {},
): Promise<void> {
  const now = new Date();
  const isInactive = input.status !== 'ACTIVE';

  const updated = await UserModel.findByIdAndUpdate(
    input.targetUserId,
    {
      $set: {
        status: input.status,
        deactivatedAt: isInactive ? now : null,
      },
      ...(isInactive ? { $inc: { tokenVersion: 1 } } : {}),
    },
    { returnDocument: 'after' },
  );

  if (!updated) {
    throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Target user not found');
  }

  if (isInactive) {
    await RefreshTokenModel.updateMany(
      { userId: updated._id, revokedAt: null },
      { $set: { revokedAt: now, revokedReason: 'USER_DEACTIVATED' } },
    );
    if (authSessionInvalidatedHook) {
      await authSessionInvalidatedHook(String(updated._id), 'USER_DEACTIVATED');
    }
  }

  await recordAuditEvent({
    actorId: input.actorId,
    actorRole: input.actorRole,
    action: 'USER_STATUS_CHANGED',
    entityType: 'User',
    entityId: String(updated._id),
    metadata: { nextStatus: input.status },
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });
}
