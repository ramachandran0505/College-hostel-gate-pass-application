import http from 'http';
import { io as createSocketClient, type Socket as ClientSocket } from 'socket.io-client';
import request from 'supertest';
import { createApp } from '../src/app';
import { runSyntheticSeed } from '../src/cli/seedDev';
import {
  AuditLogModel,
  DeviceTokenModel,
  GatePassModel,
  NotificationModel,
  SchedulerLockModel,
  UserModel,
} from '../src/models';
import { attachSocketServer, closeSocketServer } from '../src/realtime/socketServer';
import { setPushTransportForTests } from '../src/services/push.service';
import { runGatePassSweep } from '../src/services/scheduler.service';
import { resetClock, setClockForTests } from '../src/utils/clock';
import { hashPassword } from '../src/utils/password';
import { clearTestCollections, connectIsolatedTestDb, disconnectIsolatedTestDb } from './setup';

function waitForEvent<T>(socket: ClientSocket, event: string, timeoutMs = 4000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Timeout waiting for socket event: ${event}`)),
      timeoutMs,
    );
    socket.once(event, (payload: T) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
}

describe('CHGPS Phase 3C Realtime Socket.IO, Expo Push, Notifications & Scheduler', () => {
  const app = createApp();
  const seedPassword = 'SyntheticTestPass123!';
  const baseNow = new Date('2026-12-30T04:30:00.000Z');
  const dayOutIso = '2026-12-30T05:30:00.000Z';
  const dayReturnIso = '2026-12-30T09:30:00.000Z';

  let server: http.Server | null = null;
  let serverUrl = '';

  beforeAll(async () => {
    await connectIsolatedTestDb();
    server = http.createServer(app);
    attachSocketServer(server);
    await new Promise<void>((resolve) => {
      server!.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address();
    if (!addr || typeof addr === 'string') {
      throw new Error('Failed to bind ephemeral Socket.IO test server');
    }
    serverUrl = `http://127.0.0.1:${addr.port}`;
  });

  beforeEach(async () => {
    setClockForTests(() => new Date(baseNow.getTime()));
    setPushTransportForTests(null, { retryDelayMs: 5 });
    await clearTestCollections();
  });

  afterEach(() => {
    resetClock();
    setPushTransportForTests(null);
  });

  afterAll(async () => {
    await closeSocketServer();
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }
    await clearTestCollections();
    await disconnectIsolatedTestDb();
  });

  async function loginAs(identifier: string, password = seedPassword) {
    const res = await request(app).post('/api/v1/auth/login').send({
      identifier,
      password,
      deviceId: 'jest-realtime-device',
    });
    expect(res.status).toBe(200);
    return res.body.data as { accessToken: string; refreshToken: string; user: { id: string } };
  }

  function connectClient(token?: string): ClientSocket {
    return createSocketClient(serverUrl, {
      transports: ['websocket'],
      auth: token ? { token } : undefined,
      forceNew: true,
      reconnection: false,
    });
  }

  it('enforces Socket.IO JWT auth, room authorization, minimal payloads, and immediate revocation disconnect', async () => {
    const seeded = await runSyntheticSeed(seedPassword);
    const student = await loginAs('SYN_STU_01');
    const warden = await loginAs('SYN_WRD_01');
    const admin = await loginAs('SYN_ADM_01');

    // Unauthenticated socket handshake rejected
    const unauthSocket = connectClient();
    await expect(
      new Promise((resolve, reject) => {
        unauthSocket.once('connect', () => reject(new Error('Should not connect without token')));
        unauthSocket.once('connect_error', (err) => resolve(err.message));
      }),
    ).resolves.toMatch(/UNAUTHORIZED/);
    unauthSocket.close();

    // Connect authenticated Student and Warden sockets
    const stuSocket = connectClient(student.accessToken);
    const wrdSocket = connectClient(warden.accessToken);
    await Promise.all([waitForEvent(stuSocket, 'connect'), waitForEvent(wrdSocket, 'connect')]);

    // Register student push token before testing revocation deactivation
    const devReg = await request(app)
      .post('/api/v1/me/devices')
      .set('Authorization', `Bearer ${student.accessToken}`)
      .send({
        expoPushToken: 'ExponentPushToken[SyntheticStudentToken01]',
        deviceName: 'iqoo Emulator',
      });
    expect(devReg.status).toBe(201);

    // Student cannot subscribe to warden hostel room
    const roomErrorPromise = waitForEvent<{ code: string }>(stuSocket, 'room:error');
    const joinAck = await new Promise<{ ok: boolean }>((resolve) => {
      stuSocket.emit('room:join', `hostel:${seeded.hostelId}:wardens`, resolve);
    });
    expect(joinAck.ok).toBe(false);
    const roomErr = await roomErrorPromise;
    expect(roomErr.code).toBe('FORBIDDEN');

    const auditBlocked = await AuditLogModel.countDocuments({
      action: 'UNAUTHORIZED_SCOPE_ATTEMPT',
      entityType: 'SocketRoom',
    });
    expect(auditBlocked).toBeGreaterThanOrEqual(1);

    // Warden receives pass:created minimal payload (no private reason/destination!) when student creates pass
    const passCreatedPromise = waitForEvent<{ passId: string; passCode: string; passType: string }>(
      wrdSocket,
      'pass:created',
    );
    const createRes = await request(app)
      .post('/api/v1/gate-passes')
      .set('Authorization', `Bearer ${student.accessToken}`)
      .send({
        passType: 'EMERGENCY',
        destination: 'Private Medical Center',
        reason: 'Private health checkup reason',
        plannedOutAt: dayOutIso,
        plannedReturnAt: dayReturnIso,
      });
    expect(createRes.status).toBe(201);
    const createdEvent = await passCreatedPromise;
    expect(createdEvent.passType).toBe('EMERGENCY');
    expect(JSON.stringify(createdEvent)).not.toContain('Private health checkup reason');
    expect(JSON.stringify(createdEvent)).not.toContain('Private Medical Center');

    // Warden approves -> student socket receives pass:updated + notification:new
    const passUpdatedPromise = waitForEvent<{ status: string }>(stuSocket, 'pass:updated');
    const notifPromise = waitForEvent<{ type: string; body: string }>(
      stuSocket,
      'notification:new',
    );
    const passId = createRes.body.data.gatePass.id as string;
    const approveRes = await request(app)
      .post(`/api/v1/gate-passes/${passId}/approve`)
      .set('Authorization', `Bearer ${warden.accessToken}`)
      .send({});
    expect(approveRes.status).toBe(200);

    const updatedEvent = await passUpdatedPromise;
    const notifEvent = await notifPromise;
    expect(updatedEvent.status).toBe('APPROVED');
    expect(notifEvent.type).toBe('PASS_APPROVED');
    expect(notifEvent.body).not.toContain('Private health checkup reason');

    // Suspending student immediately emits session:revoked, disconnects socket, and deactivates DeviceTokens
    const revokedPromise = waitForEvent<{ reason: string }>(stuSocket, 'session:revoked');
    const disconnectPromise = waitForEvent<string>(stuSocket, 'disconnect');
    const susp = await request(app)
      .patch(`/api/v1/admin/users/${seeded.users.studentId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ status: 'SUSPENDED' });
    expect(susp.status).toBe(200);

    const revokedPayload = await revokedPromise;
    await disconnectPromise;
    expect(revokedPayload.reason).toBe('USER_DEACTIVATED');
    expect(stuSocket.connected).toBe(false);

    const activeDevices = await DeviceTokenModel.countDocuments({
      userId: seeded.users.studentId,
      isActive: true,
    });
    expect(activeDevices).toBe(0);

    stuSocket.close();
    wrdSocket.close();
  });

  it('handles Expo push retry/backoff, DeviceNotRegistered deactivation, /me profile, and notification inbox ownership', async () => {
    const seeded = await runSyntheticSeed(seedPassword);
    const student = await loginAs('SYN_STU_01');
    const warden = await loginAs('SYN_WRD_01');

    // Register two synthetic student tokens: one will hit DeviceNotRegistered, one succeeds after retries
    await request(app)
      .post('/api/v1/me/devices')
      .set('Authorization', `Bearer ${student.accessToken}`)
      .send({
        expoPushToken: 'ExponentPushToken[RetrySuccessToken01]',
        deviceName: 'Pixel Dev',
      });
    await request(app)
      .post('/api/v1/me/devices')
      .set('Authorization', `Bearer ${student.accessToken}`)
      .send({
        expoPushToken: 'ExponentPushToken[DeadDeviceToken02]',
        deviceName: 'Old Tablet',
      });

    // Reject unknown field injection on /me/profile
    const badProfile = await request(app)
      .patch('/api/v1/me/profile')
      .set('Authorization', `Bearer ${student.accessToken}`)
      .send({ phone: '+919111111111', role: 'ADMIN' });
    expect(badProfile.status).toBe(422);

    const goodProfile = await request(app)
      .patch('/api/v1/me/profile')
      .set('Authorization', `Bearer ${student.accessToken}`)
      .send({ emergencyContactPhone: '+919111111112' });
    expect(goodProfile.status).toBe(200);

    // Mock transport: fail first 2 calls with transient error, succeed 3rd call reporting 1 ok + 1 DeviceNotRegistered
    let attempts = 0;
    setPushTransportForTests(
      async (messages) => {
        attempts += 1;
        if (attempts < 3) {
          throw new Error('Transient Expo push gateway timeout');
        }
        return messages.map((msg) =>
          msg.to === 'ExponentPushToken[DeadDeviceToken02]'
            ? {
                status: 'error',
                message: 'DeviceNotRegistered',
                details: { error: 'DeviceNotRegistered' },
              }
            : { status: 'ok', id: 'ticket-retried-ok' },
        );
      },
      { retryDelayMs: 5 },
    );

    const createRes = await request(app)
      .post('/api/v1/gate-passes')
      .set('Authorization', `Bearer ${student.accessToken}`)
      .send({
        passType: 'OUTING',
        destination: 'Post Office',
        reason: 'Confidential parcel pickup',
        plannedOutAt: dayOutIso,
        plannedReturnAt: dayReturnIso,
      });
    const passId = createRes.body.data.gatePass.id as string;

    await request(app)
      .post(`/api/v1/gate-passes/${passId}/approve`)
      .set('Authorization', `Bearer ${warden.accessToken}`)
      .send({});

    expect(attempts).toBe(3);

    const deadRow = await DeviceTokenModel.findOne({
      expoPushToken: 'ExponentPushToken[DeadDeviceToken02]',
    });
    const aliveRow = await DeviceTokenModel.findOne({
      expoPushToken: 'ExponentPushToken[RetrySuccessToken01]',
    });
    expect(deadRow?.isActive).toBe(false);
    expect(aliveRow?.isActive).toBe(true);

    // Student notification inbox shows unread count and PII-free body
    const inboxRes = await request(app)
      .get('/api/v1/me/notifications?unreadOnly=true')
      .set('Authorization', `Bearer ${student.accessToken}`);
    expect(inboxRes.status).toBe(200);
    expect(inboxRes.body.data.unreadCount).toBe(1);
    const notifId = inboxRes.body.data.notifications[0].id as string;
    expect(inboxRes.body.data.notifications[0].body).not.toContain('Confidential parcel pickup');

    // Warden cannot mark student's notification read
    const crossRead = await request(app)
      .patch(`/api/v1/me/notifications/${notifId}/read`)
      .set('Authorization', `Bearer ${warden.accessToken}`);
    expect(crossRead.status).toBe(404);

    // Student marks read
    const markRead = await request(app)
      .patch(`/api/v1/me/notifications/${notifId}/read`)
      .set('Authorization', `Bearer ${student.accessToken}`);
    expect(markRead.status).toBe(200);
    expect(markRead.body.data.notification.isRead).toBe(true);

    // Another user cannot unregister student's device token
    const crossUnreg = await request(app)
      .delete(`/api/v1/me/devices/${encodeURIComponent('ExponentPushToken[RetrySuccessToken01]')}`)
      .set('Authorization', `Bearer ${warden.accessToken}`);
    expect(crossUnreg.status).toBe(404);

    const ownUnreg = await request(app)
      .delete(`/api/v1/me/devices/${encodeURIComponent('ExponentPushToken[RetrySuccessToken01]')}`)
      .set('Authorization', `Bearer ${student.accessToken}`);
    expect(ownUnreg.status).toBe(200);
    expect(seeded.users.studentId).toBeTruthy();
  });

  it('runs expiry/overdue scheduler idempotently across time-travel, repeated ticks, and multi-instance distributed locks', async () => {
    const seeded = await runSyntheticSeed(seedPassword);
    const student1 = await loginAs('SYN_STU_01');
    const warden = await loginAs('SYN_WRD_01');
    const guard = await loginAs('SYN_GRD_01');

    // Create & allocate a second student so we can test both APPROVED->EXPIRED and CHECKED_OUT->OVERDUE in one sweep
    const stu2Doc = await UserModel.create({
      role: 'STUDENT',
      fullName: 'Scheduler Student Two',
      email: 'sched.stu2@example.edu',
      institutionalId: 'SCHED_STU_02',
      phone: '+919000000888',
      emergencyContactName: 'Guardian S2',
      emergencyContactPhone: '+919000000889',
      passwordHash: await hashPassword(seedPassword),
      mustChangePassword: false,
      status: 'ACTIVE',
    });
    const admin = await loginAs('SYN_ADM_01');
    const alloc2 = await request(app)
      .post('/api/v1/admin/allocations')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        studentId: String(stu2Doc._id),
        hostelId: seeded.hostelId,
        blockId: seeded.blockId,
        roomId: seeded.secondaryRoomId,
      });
    expect(alloc2.status).toBe(201);
    const student2 = await loginAs('SCHED_STU_02');

    // Pass 1 (stays APPROVED until expired)
    const p1Res = await request(app)
      .post('/api/v1/gate-passes')
      .set('Authorization', `Bearer ${student1.accessToken}`)
      .send({
        passType: 'OUTING',
        destination: 'Library 1',
        reason: 'Study session 1',
        plannedOutAt: dayOutIso,
        plannedReturnAt: dayReturnIso,
      });
    const p1Id = p1Res.body.data.gatePass.id as string;
    await request(app)
      .post(`/api/v1/gate-passes/${p1Id}/approve`)
      .set('Authorization', `Bearer ${warden.accessToken}`)
      .send({});

    // Pass 2 (exits campus then goes OVERDUE)
    const p2Res = await request(app)
      .post('/api/v1/gate-passes')
      .set('Authorization', `Bearer ${student2.accessToken}`)
      .send({
        passType: 'OUTING',
        destination: 'Library 2',
        reason: 'Study session 2',
        plannedOutAt: dayOutIso,
        plannedReturnAt: '2026-12-30T07:30:00.000Z', // 13:00 IST
      });
    const p2Id = p2Res.body.data.gatePass.id as string;
    await request(app)
      .post(`/api/v1/gate-passes/${p2Id}/approve`)
      .set('Authorization', `Bearer ${warden.accessToken}`)
      .send({});
    const p2Detail = await request(app)
      .get(`/api/v1/gate-passes/${p2Id}`)
      .set('Authorization', `Bearer ${student2.accessToken}`);

    setClockForTests(() => new Date('2026-12-30T05:35:00.000Z'));
    await request(app)
      .post('/api/v1/gate-passes/verify-scan')
      .set('Authorization', `Bearer ${guard.accessToken}`)
      .send({
        qrToken: p2Detail.body.data.gatePass.qrToken,
        scanType: 'EXIT',
        gateId: 'MAIN_GATE',
        idempotencyKey: '11111111-1111-4111-8111-111111111111',
      });

    // Simulate multi-instance active lock held by another worker -> sweep is skipped cleanly
    const sweepTime = new Date('2026-12-30T11:00:00.000Z');
    setClockForTests(() => sweepTime);
    await SchedulerLockModel.create({
      lockKey: 'gate-pass-expiry-overdue-sweep',
      ownerId: 'remote-worker-node-9',
      lockedUntil: new Date(sweepTime.getTime() + 30_000),
      lastRunAt: sweepTime,
    });

    const lockedTick = await runGatePassSweep({ now: sweepTime, ownerId: 'local-worker-1' });
    expect(lockedTick.skippedBecauseLocked).toBe(true);

    // Advance past lock expiration -> local worker acquires lease and transitions both passes
    const afterLockTime = new Date(sweepTime.getTime() + 40_000);
    setClockForTests(() => afterLockTime);
    const firstTick = await runGatePassSweep({ now: afterLockTime, ownerId: 'local-worker-1' });
    expect(firstTick).toEqual({
      skippedBecauseLocked: false,
      expiredCount: 1,
      overdueCount: 1,
    });

    const [p1Db, p2Db] = await Promise.all([
      GatePassModel.findById(p1Id),
      GatePassModel.findById(p2Id),
    ]);
    expect(p1Db?.status).toBe('EXPIRED');
    expect(p2Db?.status).toBe('OVERDUE');

    const overdueNotifCountAfterFirst = await NotificationModel.countDocuments({
      type: 'PASS_OVERDUE',
    });
    expect(overdueNotifCountAfterFirst).toBe(2); // 1 student + 1 assigned warden

    // Repeated tick does zero duplicate transitions or notifications
    const repeatTick = await runGatePassSweep({ now: afterLockTime, ownerId: 'local-worker-2' });
    expect(repeatTick).toEqual({
      skippedBecauseLocked: false,
      expiredCount: 0,
      overdueCount: 0,
    });
    const overdueNotifCountAfterRepeat = await NotificationModel.countDocuments({
      type: 'PASS_OVERDUE',
    });
    expect(overdueNotifCountAfterRepeat).toBe(2);
  });
});
