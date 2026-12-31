import {
  ERROR_CODES,
  type NotificationDto,
  type NotificationType,
  type PassStatus,
} from '@chgps/shared';
import mongoose, { Types } from 'mongoose';
import { AppError } from '../middleware/errorHandler';
import { DeviceTokenModel, NotificationModel, UserModel, WardenAssignmentModel } from '../models';
import {
  disconnectUserSockets,
  emitNotificationNew,
  emitPassCreated,
  emitPassOverdue,
  emitPassUpdated,
} from '../realtime/socketServer';
import { nowUtc } from '../utils/clock';
import { registerSessionInvalidatedHook as registerAdminSessionHook } from './admin.service';
import { recordAuditEvent } from './audit.service';
import { getCurrentUserProfile, registerAuthSessionInvalidatedHook } from './auth.service';
import { registerPassEventDispatcher, type PassLifecycleEvent } from './gatePass.service';
import { sendPushToUsers } from './push.service';

function assertObjectId(id: string, label: string): Types.ObjectId {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(400, ERROR_CODES.INVALID_OBJECT_ID, `Invalid ${label} identifier`);
  }
  return new Types.ObjectId(id);
}

function serializeNotification(doc: {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  type: NotificationType;
  title: string;
  body: string;
  data: { passId?: string; passCode?: string; status?: PassStatus };
  isRead: boolean;
  readAt?: Date | null;
  createdAt: Date;
}): NotificationDto {
  return {
    id: String(doc._id),
    userId: String(doc.userId),
    type: doc.type,
    title: doc.title,
    body: doc.body,
    data: {
      passId: doc.data?.passId,
      passCode: doc.data?.passCode,
      status: doc.data?.status,
    },
    isRead: doc.isRead,
    readAt: doc.readAt?.toISOString() ?? null,
    createdAt: doc.createdAt.toISOString(),
  };
}

/**
 * Persists an idempotent notification record (`userId + dedupKey`) and returns it if newly created.
 */
async function createIdempotentNotification(input: {
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  data: { passId?: string; passCode?: string; status?: PassStatus };
  dedupKey: string;
}) {
  try {
    const created = await NotificationModel.create({
      userId: assertObjectId(input.userId, 'userId'),
      type: input.type,
      title: input.title,
      body: input.body,
      data: input.data,
      dedupKey: input.dedupKey,
      isRead: false,
      pushStatus: 'PENDING',
      pushAttempts: 0,
      createdAt: nowUtc(),
    });
    return created;
  } catch (err: unknown) {
    if (
      typeof err === 'object' &&
      err !== null &&
      'code' in err &&
      (err as { code?: number }).code === 11000
    ) {
      return null;
    }
    throw err;
  }
}

async function notifyRecipientWithPush(input: {
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  data: { passId?: string; passCode?: string; status?: PassStatus };
  dedupKey: string;
  priority?: 'default' | 'high';
}): Promise<void> {
  const notif = await createIdempotentNotification(input);
  if (!notif) {
    return;
  }

  emitNotificationNew(input.userId, {
    notificationId: String(notif._id),
    type: input.type,
    title: input.title,
    body: input.body,
    data: input.data,
  });

  const pushRes = await sendPushToUsers({
    userIds: [input.userId],
    title: input.title,
    body: input.body,
    data: {
      passId: input.data.passId ?? '',
      passCode: input.data.passCode ?? '',
      status: input.data.status ?? '',
      type: input.type,
    },
    priority: input.priority ?? 'high',
  });

  const pushStatus = pushRes.attempted === 0 ? 'SKIPPED' : pushRes.sent > 0 ? 'SENT' : 'FAILED';

  await NotificationModel.updateOne(
    { _id: notif._id },
    {
      $set: {
        pushStatus,
        pushAttempts: pushRes.attempted > 0 ? 1 : 0,
      },
    },
  );
}

/**
 * Privacy-safe lock-screen copy: never exposes private `reason` or `destination`.
 */
export async function handlePassLifecycleEvent(event: PassLifecycleEvent): Promise<void> {
  const { pass, kind } = event;
  const passId = String(pass._id);
  const studentId = String(pass.studentId);
  const hostelId = String(pass.hostelId);
  const now = nowUtc();

  const wardenAssignments = await WardenAssignmentModel.find({
    hostelId: pass.hostelId,
    isActive: true,
  })
    .select('wardenId')
    .lean();
  const wardenIds = wardenAssignments.map((w) => String(w.wardenId));

  if (kind === 'PASS_CREATED') {
    emitPassCreated(hostelId, {
      passId,
      passCode: pass.passCode,
      passType: pass.passType,
      hostelId,
      plannedOutAt: pass.plannedOutAt.toISOString(),
    });

    const isEmergency = pass.passType === 'EMERGENCY';
    const type: NotificationType = isEmergency ? 'EMERGENCY_ALERT' : 'PASS_CREATED';
    const title = isEmergency ? 'Urgent Emergency Pass Request' : 'New Gate Pass Request';
    const body = isEmergency
      ? `Emergency request ${pass.passCode} awaiting immediate review.`
      : `Pass request ${pass.passCode} submitted for hostel ${pass.hostelCode}.`;

    for (const wardenId of wardenIds) {
      await notifyRecipientWithPush({
        userId: wardenId,
        type,
        title,
        body,
        data: { passId, passCode: pass.passCode, status: pass.status },
        dedupKey: `${kind}:${passId}:${wardenId}`,
        priority: 'high',
      });
    }
    return;
  }

  emitPassUpdated(
    {
      studentId,
      hostelId,
      includeGates: [
        'PASS_APPROVED',
        'PASS_CANCELLED',
        'PASS_EXITED',
        'PASS_RETURNED',
        'MANUAL_VERIFICATION',
      ].includes(kind),
    },
    {
      passId,
      passCode: pass.passCode,
      previousStatus: event.previousStatus ?? pass.status,
      status: pass.status,
      updatedAt: now.toISOString(),
    },
  );

  if (kind === 'PASS_OVERDUE') {
    const overdueMinutes = Math.max(
      1,
      Math.ceil((now.getTime() - pass.plannedReturnAt.getTime()) / 60_000),
    );
    emitPassOverdue({ studentId, hostelId }, { passId, passCode: pass.passCode, overdueMinutes });

    await notifyRecipientWithPush({
      userId: studentId,
      type: 'PASS_OVERDUE',
      title: 'Gate Pass Overdue',
      body: `Pass ${pass.passCode} has exceeded planned return time. Please check in at campus gate.`,
      data: { passId, passCode: pass.passCode, status: pass.status },
      dedupKey: `PASS_OVERDUE:${passId}:${studentId}`,
    });

    for (const wardenId of wardenIds) {
      await notifyRecipientWithPush({
        userId: wardenId,
        type: 'PASS_OVERDUE',
        title: 'Student Overdue Alert',
        body: `Pass ${pass.passCode} (${pass.studentRollNumber}) is overdue by ${overdueMinutes} min.`,
        data: { passId, passCode: pass.passCode, status: pass.status },
        dedupKey: `PASS_OVERDUE:${passId}:${wardenId}`,
      });
    }
    return;
  }

  if (kind === 'MANUAL_VERIFICATION') {
    for (const recipientId of [studentId, ...wardenIds]) {
      await notifyRecipientWithPush({
        userId: recipientId,
        type: 'MANUAL_VERIFICATION',
        title: 'Audited Manual Gate Verification',
        body: `Pass ${pass.passCode} recorded manual ${pass.status === 'COMPLETED' ? 'entry' : 'exit'} at ${event.gateId ?? 'CAMPUS_GATE'}.`,
        data: { passId, passCode: pass.passCode, status: pass.status },
        dedupKey: `MANUAL_VERIFICATION:${pass.status}:${passId}:${recipientId}`,
      });
    }
    return;
  }

  const studentMessages: Partial<
    Record<PassLifecycleEvent['kind'], { type: NotificationType; title: string; body: string }>
  > = {
    PASS_APPROVED: {
      type: 'PASS_APPROVED',
      title: 'Gate Pass Approved',
      body: `Pass ${pass.passCode} is approved and ready for QR display.`,
    },
    PASS_REJECTED: {
      type: 'PASS_REJECTED',
      title: 'Gate Pass Declined',
      body: `Pass ${pass.passCode} was declined by warden.`,
    },
    PASS_CANCELLED: {
      type: 'PASS_CANCELLED',
      title: 'Gate Pass Cancelled',
      body: `Pass ${pass.passCode} has been cancelled.`,
    },
    PASS_EXPIRED: {
      type: 'PASS_EXPIRED',
      title: 'Gate Pass Expired',
      body: `Pass ${pass.passCode} exit window expired without checkout.`,
    },
    PASS_EXITED: {
      type: 'PASS_EXITED',
      title: 'Campus Exit Recorded',
      body: `Exit verified for pass ${pass.passCode} at ${event.gateId ?? 'gate'}.`,
    },
    PASS_RETURNED: {
      type: 'PASS_RETURNED',
      title: 'Campus Return Recorded',
      body: `Return verified for pass ${pass.passCode}. Status: COMPLETED.`,
    },
    PASS_EXTENDED: {
      type: 'PASS_EXTENDED',
      title: 'Gate Pass Extended',
      body: `Return window for pass ${pass.passCode} has been updated.`,
    },
  };

  const msg = studentMessages[kind];
  if (msg) {
    await notifyRecipientWithPush({
      userId: studentId,
      type: msg.type,
      title: msg.title,
      body: msg.body,
      data: { passId, passCode: pass.passCode, status: pass.status },
      dedupKey: `${kind}:${passId}:${pass.status}`,
    });
  }
}

export async function handleSessionInvalidated(userId: string, reason: string): Promise<void> {
  await DeviceTokenModel.updateMany(
    { userId: assertObjectId(userId, 'userId'), isActive: true },
    { $set: { isActive: false } },
  );
  await disconnectUserSockets(userId, reason);
}

export function initializeRealtimeAndNotificationHooks(): void {
  registerPassEventDispatcher(handlePassLifecycleEvent);
  registerAdminSessionHook(handleSessionInvalidated);
  registerAuthSessionInvalidatedHook(handleSessionInvalidated);
}

export async function updateOwnProfile(
  userId: string,
  input: {
    phone?: string;
    emergencyContactName?: string;
    emergencyContactPhone?: string;
  },
) {
  const userOid = assertObjectId(userId, 'userId');
  const $set: Record<string, unknown> = {};
  if (input.phone !== undefined) $set.phone = input.phone;
  if (input.emergencyContactName !== undefined) {
    $set.emergencyContactName = input.emergencyContactName;
  }
  if (input.emergencyContactPhone !== undefined) {
    $set.emergencyContactPhone = input.emergencyContactPhone;
  }

  const updated = await UserModel.findByIdAndUpdate(
    userOid,
    { $set },
    { returnDocument: 'after', runValidators: true },
  );
  if (!updated) {
    throw new AppError(404, ERROR_CODES.NOT_FOUND, 'User not found');
  }
  return getCurrentUserProfile(userId);
}

export async function registerDeviceToken(
  userId: string,
  role: string,
  input: { expoPushToken: string; deviceName: string },
) {
  const userOid = assertObjectId(userId, 'userId');
  const now = nowUtc();

  const device = await DeviceTokenModel.findOneAndUpdate(
    { expoPushToken: input.expoPushToken },
    {
      $set: {
        userId: userOid,
        platform: 'android',
        deviceName: input.deviceName,
        isActive: true,
        lastSeenAt: now,
      },
    },
    { upsert: true, returnDocument: 'after', runValidators: true },
  );

  await recordAuditEvent({
    actorId: userOid,
    actorRole: role,
    action: 'DEVICE_REGISTERED',
    entityType: 'DeviceToken',
    entityId: String(device._id),
    metadata: { platform: device.platform, deviceName: device.deviceName },
  });

  return {
    id: String(device._id),
    platform: device.platform,
    deviceName: device.deviceName,
    isActive: device.isActive,
    lastSeenAt: device.lastSeenAt.toISOString(),
  };
}

export async function unregisterDeviceToken(userId: string, role: string, rawToken: string) {
  const userOid = assertObjectId(userId, 'userId');
  const token = decodeURIComponent(rawToken).trim();

  const deleted = await DeviceTokenModel.findOneAndUpdate(
    { expoPushToken: token, userId: userOid },
    { $set: { isActive: false } },
    { returnDocument: 'after' },
  );

  if (!deleted) {
    throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Registered device token not found for user');
  }

  await recordAuditEvent({
    actorId: userOid,
    actorRole: role,
    action: 'DEVICE_UNREGISTERED',
    entityType: 'DeviceToken',
    entityId: String(deleted._id),
  });

  return { unregistered: true };
}

export async function listUserNotifications(
  userId: string,
  query: { page: number; limit: number; unreadOnly?: boolean },
) {
  const userOid = assertObjectId(userId, 'userId');
  const filter: Record<string, unknown> = { userId: userOid };
  if (query.unreadOnly) {
    filter.isRead = false;
  }

  const skip = (query.page - 1) * query.limit;
  const [items, total, unreadCount] = await Promise.all([
    NotificationModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(query.limit).lean(),
    NotificationModel.countDocuments(filter),
    NotificationModel.countDocuments({ userId: userOid, isRead: false }),
  ]);

  return {
    items: items.map((doc) => serializeNotification(doc)),
    unreadCount,
    total,
    page: query.page,
    limit: query.limit,
  };
}

export async function markNotificationRead(userId: string, notificationId: string) {
  const userOid = assertObjectId(userId, 'userId');
  const notifOid = assertObjectId(notificationId, 'notificationId');
  const now = nowUtc();

  const updated = await NotificationModel.findOneAndUpdate(
    { _id: notifOid, userId: userOid },
    { $set: { isRead: true, readAt: now } },
    { returnDocument: 'after' },
  ).lean();

  if (!updated) {
    throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Notification not found');
  }

  return serializeNotification(updated);
}

export async function markAllNotificationsRead(userId: string) {
  const userOid = assertObjectId(userId, 'userId');
  const now = nowUtc();
  const res = await NotificationModel.updateMany(
    { userId: userOid, isRead: false },
    { $set: { isRead: true, readAt: now } },
  );
  return { markedCount: res.modifiedCount };
}
