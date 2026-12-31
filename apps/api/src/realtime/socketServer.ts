import type {
  SocketNotificationNewPayload,
  SocketPassCreatedPayload,
  SocketPassOverduePayload,
  SocketPassUpdatedPayload,
  UserRole,
} from '@chgps/shared';
import type { Server as HttpServer } from 'http';
import { Server as SocketIOServer, type Socket } from 'socket.io';
import { env } from '../config/env';
import { UserModel, WardenAssignmentModel } from '../models';
import { recordAuditEvent } from '../services/audit.service';
import { verifyAccessToken } from '../utils/jwt';

interface SocketAuthData {
  userId: string;
  role: UserRole;
  tokenVersion: number;
}

let ioInstance: SocketIOServer | null = null;

function extractToken(socket: Socket): string | null {
  const authToken = socket.handshake.auth?.token;
  if (typeof authToken === 'string' && authToken.trim().length > 0) {
    return authToken.trim();
  }
  const header = socket.handshake.headers.authorization;
  if (typeof header === 'string' && header.startsWith('Bearer ')) {
    return header.slice('Bearer '.length).trim();
  }
  return null;
}

async function isAuthorizedRoomRequest(auth: SocketAuthData, room: string): Promise<boolean> {
  if (room === `user:${auth.userId}`) {
    return true;
  }
  if (room === 'gates:active') {
    return auth.role === 'SECURITY_GUARD';
  }
  const hostelMatch = room.match(/^hostel:([a-f\d]{24}):wardens$/i);
  if (hostelMatch && auth.role === 'WARDEN') {
    const hostelId = hostelMatch[1];
    const assigned = await WardenAssignmentModel.findOne({
      wardenId: auth.userId,
      hostelId,
      isActive: true,
    })
      .select('_id')
      .lean();
    return Boolean(assigned);
  }
  return false;
}

export function attachSocketServer(httpServer: HttpServer): SocketIOServer {
  if (ioInstance) {
    return ioInstance;
  }

  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: env.CORS_ORIGIN === '*' ? true : env.CORS_ORIGIN.split(',').map((o) => o.trim()),
      credentials: true,
    },
  });

  io.use(async (socket, next) => {
    try {
      const token = extractToken(socket);
      if (!token) {
        next(new Error('UNAUTHORIZED: Missing token'));
        return;
      }

      const payload = verifyAccessToken(token);
      const user = await UserModel.findById(payload.sub)
        .select('role status tokenVersion mustChangePassword')
        .lean();

      if (
        !user ||
        user.status !== 'ACTIVE' ||
        user.tokenVersion !== payload.tokenVersion ||
        user.role !== payload.role ||
        user.mustChangePassword
      ) {
        next(new Error('UNAUTHORIZED: Session inactive or revoked'));
        return;
      }

      socket.data.auth = {
        userId: String(user._id),
        role: user.role,
        tokenVersion: user.tokenVersion,
      } satisfies SocketAuthData;
      next();
    } catch {
      next(new Error('UNAUTHORIZED: Invalid token'));
    }
  });

  io.on('connection', async (socket) => {
    const auth = socket.data.auth as SocketAuthData | undefined;
    if (!auth) {
      socket.disconnect(true);
      return;
    }

    await socket.join(`user:${auth.userId}`);

    if (auth.role === 'WARDEN') {
      const assignments = await WardenAssignmentModel.find({
        wardenId: auth.userId,
        isActive: true,
      })
        .select('hostelId')
        .lean();
      for (const a of assignments) {
        await socket.join(`hostel:${String(a.hostelId)}:wardens`);
      }
    } else if (auth.role === 'SECURITY_GUARD') {
      await socket.join('gates:active');
    }

    const handleJoinAttempt = async (room: unknown, ack?: (res: { ok: boolean }) => void) => {
      const roomName = typeof room === 'string' ? room.trim() : '';
      const allowed = roomName ? await isAuthorizedRoomRequest(auth, roomName) : false;
      if (!allowed) {
        await recordAuditEvent({
          actorId: auth.userId,
          actorRole: auth.role,
          action: 'UNAUTHORIZED_SCOPE_ATTEMPT',
          entityType: 'SocketRoom',
          entityId: roomName || 'UNKNOWN',
        });
        socket.emit('room:error', {
          code: 'FORBIDDEN',
          message: 'Unauthorized Socket.IO room subscription blocked',
        });
        ack?.({ ok: false });
        return;
      }
      await socket.join(roomName);
      ack?.({ ok: true });
    };

    socket.on('room:join', handleJoinAttempt);
    socket.on('join', handleJoinAttempt);
  });

  ioInstance = io;
  return io;
}

export function getSocketServer(): SocketIOServer | null {
  return ioInstance;
}

export async function closeSocketServer(): Promise<void> {
  if (!ioInstance) return;
  await ioInstance.close();
  ioInstance = null;
}

export async function disconnectUserSockets(userId: string, reason: string): Promise<void> {
  if (!ioInstance) return;
  const room = `user:${userId}`;
  ioInstance.to(room).emit('session:revoked', { reason });
  ioInstance.in(room).disconnectSockets(true);
}

export function emitPassCreated(hostelId: string, payload: SocketPassCreatedPayload): void {
  ioInstance?.to(`hostel:${hostelId}:wardens`).emit('pass:created', payload);
}

export function emitPassUpdated(
  targets: { studentId: string; hostelId: string; includeGates?: boolean },
  payload: SocketPassUpdatedPayload,
): void {
  const emitter = ioInstance;
  if (!emitter) return;
  emitter.to(`user:${targets.studentId}`).emit('pass:updated', payload);
  emitter.to(`hostel:${targets.hostelId}:wardens`).emit('pass:updated', payload);
  if (targets.includeGates) {
    emitter.to('gates:active').emit('pass:updated', payload);
  }
}

export function emitPassOverdue(
  targets: { studentId: string; hostelId: string },
  payload: SocketPassOverduePayload,
): void {
  const emitter = ioInstance;
  if (!emitter) return;
  emitter.to(`user:${targets.studentId}`).emit('pass:overdue', payload);
  emitter.to(`hostel:${targets.hostelId}:wardens`).emit('pass:overdue', payload);
  emitter.to('gates:active').emit('pass:overdue', payload);
}

export function emitNotificationNew(userId: string, payload: SocketNotificationNewPayload): void {
  ioInstance?.to(`user:${userId}`).emit('notification:new', payload);
}
