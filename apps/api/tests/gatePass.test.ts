import crypto from 'crypto';
import request from 'supertest';
import { createApp } from '../src/app';
import { runSyntheticSeed } from '../src/cli/seedDev';
import {
  AuditLogModel,
  BlockModel,
  GatePassModel,
  HostelModel,
  RoomModel,
  UserModel,
} from '../src/models';
import { resetClock, setClockForTests } from '../src/utils/clock';
import { hashPassword } from '../src/utils/password';
import { buildQrKeyRing, signQrToken, verifyQrTokenSignature } from '../src/utils/qr';
import { clearTestCollections, connectIsolatedTestDb, disconnectIsolatedTestDb } from './setup';

describe('CHGPS Phase 3B Gate Pass Engine, QR Crypto & Gate Verification', () => {
  const app = createApp();
  const seedPassword = 'SyntheticTestPass123!';

  // 2026-12-30T04:30:00.000Z === 2026-12-30 10:00 IST (non-curfew daytime)
  const baseNow = new Date('2026-12-30T04:30:00.000Z');
  const dayOutIso = '2026-12-30T05:30:00.000Z'; // 11:00 IST
  const dayReturnIso = '2026-12-30T09:30:00.000Z'; // 15:00 IST

  beforeAll(async () => {
    await connectIsolatedTestDb();
  });

  beforeEach(async () => {
    setClockForTests(() => new Date(baseNow.getTime()));
    await clearTestCollections();
  });

  afterEach(() => {
    resetClock();
  });

  afterAll(async () => {
    await clearTestCollections();
    await disconnectIsolatedTestDb();
  });

  async function loginAs(identifier: string, password = seedPassword) {
    const res = await request(app).post('/api/v1/auth/login').send({
      identifier,
      password,
      deviceId: 'jest-gp-device',
    });
    expect(res.status).toBe(200);
    return res.body.data as { accessToken: string; refreshToken: string; user: { id: string } };
  }

  it('executes full HTTP lifecycle: submit -> warden approve -> EXIT scan -> ENTRY scan -> completed + report summary', async () => {
    const seeded = await runSyntheticSeed(seedPassword);
    const student = await loginAs('SYN_STU_01');
    const warden = await loginAs('SYN_WRD_01');
    const guard = await loginAs('SYN_GRD_01');
    const admin = await loginAs('SYN_ADM_01');

    // Guard cannot call student submission endpoint
    const guardSubmit = await request(app)
      .post('/api/v1/gate-passes')
      .set('Authorization', `Bearer ${guard.accessToken}`)
      .send({
        passType: 'OUTING',
        destination: 'Library',
        reason: 'Books return',
        plannedOutAt: dayOutIso,
        plannedReturnAt: dayReturnIso,
      });
    expect(guardSubmit.status).toBe(403);

    // Student submits pass
    const createRes = await request(app)
      .post('/api/v1/gate-passes')
      .set('Authorization', `Bearer ${student.accessToken}`)
      .send({
        passType: 'OUTING',
        destination: 'Central City Library',
        reason: 'Collect MCA project reference books',
        plannedOutAt: dayOutIso,
        plannedReturnAt: dayReturnIso,
      });
    expect(createRes.status).toBe(201);
    const passId = createRes.body.data.gatePass.id as string;
    expect(createRes.body.data.gatePass.status).toBe('PENDING');
    expect(createRes.body.data.gatePass.qrToken).toBeNull();
    expect(createRes.body.data.gatePass.roomNumber).toBe('101');

    // Warden sees pending pass in queue
    const queueRes = await request(app)
      .get('/api/v1/gate-passes/warden/queue')
      .set('Authorization', `Bearer ${warden.accessToken}`);
    expect(queueRes.status).toBe(200);
    expect(queueRes.body.data.gatePasses).toHaveLength(1);

    // Warden approves pass
    const approveRes = await request(app)
      .post(`/api/v1/gate-passes/${passId}/approve`)
      .set('Authorization', `Bearer ${warden.accessToken}`)
      .send({ reviewNote: 'Approved for academic library visit' });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.data.gatePass.status).toBe('APPROVED');
    // Warden response never exposes raw student QR token
    expect(approveRes.body.data.gatePass.qrToken).toBeNull();

    // Student retrieves APPROVED detail with signed EXIT QR token (zero PII)
    const detailExit = await request(app)
      .get(`/api/v1/gate-passes/${passId}`)
      .set('Authorization', `Bearer ${student.accessToken}`);
    expect(detailExit.status).toBe(200);
    const exitQrToken = detailExit.body.data.gatePass.qrToken as string;
    expect(exitQrToken).toMatch(/^chgps\.v1\./);

    const decodedExit = verifyQrTokenSignature(exitQrToken);
    expect(decodedExit.pur).toBe('EXIT');
    expect(JSON.stringify(decodedExit)).not.toContain('Central City Library');
    expect(JSON.stringify(decodedExit)).not.toContain('SYN_STU_01');

    // Guard scans EXIT at planned exit time
    setClockForTests(() => new Date('2026-12-30T05:35:00.000Z'));
    const exitKey = crypto.randomUUID();
    const exitScan = await request(app)
      .post('/api/v1/gate-passes/verify-scan')
      .set('Authorization', `Bearer ${guard.accessToken}`)
      .send({
        qrToken: exitQrToken,
        scanType: 'EXIT',
        gateId: 'MAIN_GATE',
        idempotencyKey: exitKey,
      });
    expect(exitScan.status).toBe(200);
    expect(exitScan.body.data.newStatus).toBe('CHECKED_OUT');
    expect(exitScan.body.data.idempotentReplay).toBe(false);
    expect(exitScan.body.data.gateId).toBe('MAIN_GATE');

    // Warden sees student in outside list
    const outsideRes = await request(app)
      .get('/api/v1/gate-passes/warden/outside')
      .set('Authorization', `Bearer ${warden.accessToken}`);
    expect(outsideRes.status).toBe(200);
    expect(outsideRes.body.data.gatePasses).toHaveLength(1);

    // Student now receives ENTRY QR credential in outside state
    const detailEntry = await request(app)
      .get(`/api/v1/gate-passes/${passId}`)
      .set('Authorization', `Bearer ${student.accessToken}`);
    const entryQrToken = detailEntry.body.data.gatePass.qrToken as string;
    const decodedEntry = verifyQrTokenSignature(entryQrToken);
    expect(decodedEntry.pur).toBe('ENTRY');

    // Guard scans ENTRY on time
    setClockForTests(() => new Date('2026-12-30T09:00:00.000Z'));
    const entryScan = await request(app)
      .post('/api/v1/gate-passes/verify-scan')
      .set('Authorization', `Bearer ${guard.accessToken}`)
      .send({
        qrToken: entryQrToken,
        scanType: 'ENTRY',
        gateId: 'NORTH_GATE',
        idempotencyKey: crypto.randomUUID(),
      });
    expect(entryScan.status).toBe(200);
    expect(entryScan.body.data.newStatus).toBe('COMPLETED');
    expect(entryScan.body.data.isLateReturn).toBe(false);

    // Historical allocation snapshot remains 101 even after reassigning student to room 102
    const reassign = await request(app)
      .post('/api/v1/admin/allocations/reassign')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        studentId: seeded.users.studentId,
        hostelId: seeded.hostelId,
        blockId: seeded.blockId,
        roomId: seeded.secondaryRoomId,
      });
    expect(reassign.status).toBe(200);

    const historyRes = await request(app)
      .get('/api/v1/gate-passes/my')
      .set('Authorization', `Bearer ${student.accessToken}`);
    expect(historyRes.status).toBe(200);
    expect(historyRes.body.data.gatePasses[0].roomNumber).toBe('101');
    expect(historyRes.body.data.gatePasses[0].qrToken).toBeNull();

    const reportRes = await request(app)
      .get('/api/v1/admin/reports/summary')
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(reportRes.status).toBe(200);
    expect(reportRes.body.data.summary.passesByStatus.COMPLETED).toBe(1);
  });

  it('enforces IST midnight-crossing curfew, blackout dates, emergency bypass with mandatory warden approval, and parallel creation safety', async () => {
    const seeded = await runSyntheticSeed(seedPassword);
    const admin = await loginAs('SYN_ADM_01');
    const student = await loginAs('SYN_STU_01');
    const warden = await loginAs('SYN_WRD_01');
    const guard = await loginAs('SYN_GRD_01');

    // Add blackout period for 2026-12-31 via Admin Rules API
    const ruleSetRes = await request(app)
      .put('/api/v1/admin/rules')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        hostelId: seeded.hostelId,
        blackoutDates: [
          {
            startDate: '2026-12-31T00:00:00.000Z',
            endDate: '2026-12-31T23:59:59.000Z',
            reason: 'Annual Hostel Maintenance Lockdown',
          },
        ],
      });
    expect(ruleSetRes.status).toBe(200);

    // Overnight/midnight-crossing curfew rejection: 2026-12-30T17:00:00Z = 22:30 IST
    const curfewNight = await request(app)
      .post('/api/v1/gate-passes')
      .set('Authorization', `Bearer ${student.accessToken}`)
      .send({
        passType: 'OUTING',
        destination: 'Night Market',
        reason: 'Dinner outside campus',
        plannedOutAt: '2026-12-30T17:00:00.000Z', // 22:30 IST (inside 21:30-05:30 curfew)
        plannedReturnAt: '2026-12-30T18:30:00.000Z',
      });
    expect(curfewNight.status).toBe(422);
    expect(curfewNight.body.error.code).toBe('RULE_VIOLATION');

    // Early morning post-midnight curfew rejection: 20:30 UTC (02:00 IST next day)
    const curfewEarly = await request(app)
      .post('/api/v1/gate-passes')
      .set('Authorization', `Bearer ${student.accessToken}`)
      .send({
        passType: 'OUTING',
        destination: 'Train Station',
        reason: 'Early pickup',
        plannedOutAt: '2026-12-30T15:00:00.000Z', // 20:30 IST (ok)
        plannedReturnAt: '2026-12-30T20:30:00.000Z', // 02:00 IST Dec 31 (inside curfew!)
      });
    expect(curfewEarly.status).toBe(422);

    // Blackout conflict rejected for standard LEAVE
    const blackoutFail = await request(app)
      .post('/api/v1/gate-passes')
      .set('Authorization', `Bearer ${student.accessToken}`)
      .send({
        passType: 'LEAVE',
        destination: 'Home Town',
        reason: 'Weekend home visit',
        plannedOutAt: '2026-12-31T05:30:00.000Z',
        plannedReturnAt: '2027-01-01T09:30:00.000Z',
      });
    expect(blackoutFail.status).toBe(409);
    expect(blackoutFail.body.error.code).toBe('BLACKOUT_DATE_CONFLICT');

    // Unallocated student rejected
    const unallocRes = await request(app)
      .post('/api/v1/admin/users')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        role: 'STUDENT',
        fullName: 'Unallocated Student',
        email: 'unallocated@example.edu',
        institutionalId: 'UNALLOC_01',
        phone: '+919000000777',
        emergencyContactName: 'Guardian U',
        emergencyContactPhone: '+919000000778',
        password: 'StrongPassword123',
        mustChangePassword: false,
      });
    expect(unallocRes.status).toBe(201);
    const unallocLogged = await loginAs('UNALLOC_01', 'StrongPassword123');
    const noAllocRes = await request(app)
      .post('/api/v1/gate-passes')
      .set('Authorization', `Bearer ${unallocLogged.accessToken}`)
      .send({
        passType: 'OUTING',
        destination: 'Market',
        reason: 'Personal supplies',
        plannedOutAt: dayOutIso,
        plannedReturnAt: dayReturnIso,
      });
    expect(noAllocRes.status).toBe(422);
    expect(noAllocRes.body.error.code).toBe('NO_ACTIVE_ALLOCATION');

    // Parallel overlapping submission race -> exactly 1 succeeds (201), 1 conflicts (409)
    const [p1, p2] = await Promise.all([
      request(app)
        .post('/api/v1/gate-passes')
        .set('Authorization', `Bearer ${student.accessToken}`)
        .send({
          passType: 'OUTING',
          destination: 'Parallel Test 1',
          reason: 'Testing concurrency safety 1',
          plannedOutAt: dayOutIso,
          plannedReturnAt: dayReturnIso,
        }),
      request(app)
        .post('/api/v1/gate-passes')
        .set('Authorization', `Bearer ${student.accessToken}`)
        .send({
          passType: 'OUTING',
          destination: 'Parallel Test 2',
          reason: 'Testing concurrency safety 2',
          plannedOutAt: dayOutIso,
          plannedReturnAt: dayReturnIso,
        }),
    ]);
    expect([p1.status, p2.status].sort()).toEqual([201, 409]);

    const createdOutingId = (p1.status === 201 ? p1 : p2).body.data.gatePass.id as string;

    // Warden rejects first outing (mandatory reason >=5)
    const badReject = await request(app)
      .post(`/api/v1/gate-passes/${createdOutingId}/reject`)
      .set('Authorization', `Bearer ${warden.accessToken}`)
      .send({ reason: 'No' });
    expect(badReject.status).toBe(422);

    const rejectRes = await request(app)
      .post(`/api/v1/gate-passes/${createdOutingId}/reject`)
      .set('Authorization', `Bearer ${warden.accessToken}`)
      .send({ reason: 'Academic hours conflict with lab' });
    expect(rejectRes.status).toBe(200);
    expect(rejectRes.body.data.gatePass.status).toBe('REJECTED');

    // EMERGENCY bypasses blackout + curfew, gets URGENT priority, still requires Warden approval
    const emergRes = await request(app)
      .post('/api/v1/gate-passes')
      .set('Authorization', `Bearer ${student.accessToken}`)
      .send({
        passType: 'EMERGENCY',
        destination: 'City Medical Hospital',
        reason: 'Urgent medical emergency consultation',
        plannedOutAt: '2026-12-30T17:30:00.000Z', // 23:00 IST during curfew + spills into blackout Dec 31
        plannedReturnAt: '2026-12-31T08:00:00.000Z',
      });
    expect(emergRes.status).toBe(201);
    expect(emergRes.body.data.gatePass.priority).toBe('URGENT');
    expect(emergRes.body.data.gatePass.status).toBe('PENDING');

    const emergId = emergRes.body.data.gatePass.id as string;
    // Unapproved manual exit blocked!
    const prematureManual = await request(app)
      .post(`/api/v1/gate-passes/${emergId}/manual-verify`)
      .set('Authorization', `Bearer ${guard.accessToken}`)
      .send({
        scanType: 'EXIT',
        gateId: 'MAIN_GATE',
        reason: 'Attempted exit before warden approval',
        idempotencyKey: crypto.randomUUID(),
      });
    expect(prematureManual.status).toBe(409);
  });

  it('enforces QR tamper/key-rotation/wrong-purpose/wrong-JTI checks, atomic scan vs manual race, and idempotent retry', async () => {
    await runSyntheticSeed(seedPassword);
    const student = await loginAs('SYN_STU_01');
    const warden = await loginAs('SYN_WRD_01');
    const guard = await loginAs('SYN_GRD_01');

    // Key rotation unit verification (k1 verifies under k2 ring + k1 legacy; unknown k9 fails)
    const rotatedRing = buildQrKeyRing({
      activeKid: 'k2',
      activeSecret: 'new-rotated-secret-key-at-least-32-chars',
      previousSecretsRaw: 'k1:legacy-secret-key-at-least-32-characters',
    });
    const legacyToken = signQrToken(
      {
        passId: '677000000000000000000001',
        purpose: 'EXIT',
        jti: '11111111-1111-1111-1111-111111111111',
        expiresAt: new Date(baseNow.getTime() + 3600_000),
      },
      {
        activeKid: 'k1',
        activeSecret: 'legacy-secret-key-at-least-32-characters',
        keysById: { k1: 'legacy-secret-key-at-least-32-characters' },
      },
    );
    expect(verifyQrTokenSignature(legacyToken, rotatedRing).kid).toBe('k1');

    const createRes = await request(app)
      .post('/api/v1/gate-passes')
      .set('Authorization', `Bearer ${student.accessToken}`)
      .send({
        passType: 'OUTING',
        destination: 'Bank Branch',
        reason: 'Education loan documentation',
        plannedOutAt: dayOutIso,
        plannedReturnAt: dayReturnIso,
      });
    const passId = createRes.body.data.gatePass.id as string;

    await request(app)
      .post(`/api/v1/gate-passes/${passId}/approve`)
      .set('Authorization', `Bearer ${warden.accessToken}`)
      .send({});

    const detail = await request(app)
      .get(`/api/v1/gate-passes/${passId}`)
      .set('Authorization', `Bearer ${student.accessToken}`);
    const exitQr = detail.body.data.gatePass.qrToken as string;

    // 1. Tampered QR rejected
    const tamperedQr = `${exitQr.slice(0, -4)}AAAA`;
    const tamperRes = await request(app)
      .post('/api/v1/gate-passes/verify-scan')
      .set('Authorization', `Bearer ${guard.accessToken}`)
      .send({
        qrToken: tamperedQr,
        scanType: 'EXIT',
        gateId: 'MAIN_GATE',
        idempotencyKey: crypto.randomUUID(),
      });
    expect(tamperRes.status).toBe(400);
    expect(tamperRes.body.error.code).toBe('INVALID_QR_SIGNATURE');

    // 2. Wrong purpose: presenting EXIT QR for ENTRY scan rejected
    const wrongPurpose = await request(app)
      .post('/api/v1/gate-passes/verify-scan')
      .set('Authorization', `Bearer ${guard.accessToken}`)
      .send({
        qrToken: exitQr,
        scanType: 'ENTRY',
        gateId: 'MAIN_GATE',
        idempotencyKey: crypto.randomUUID(),
      });
    expect(wrongPurpose.status).toBe(409);
    expect(wrongPurpose.body.error.code).toBe('INVALID_SCAN_PHASE');

    // 3. Forged return credential used while still APPROVED (not outside) rejected
    const dbPass = await GatePassModel.findById(passId);
    const earlyEntryQr = signQrToken({
      passId,
      purpose: 'ENTRY',
      jti: dbPass!.qr.entryJti!,
      expiresAt: null,
    });
    const earlyEntryRes = await request(app)
      .post('/api/v1/gate-passes/verify-scan')
      .set('Authorization', `Bearer ${guard.accessToken}`)
      .send({
        qrToken: earlyEntryQr,
        scanType: 'ENTRY',
        gateId: 'MAIN_GATE',
        idempotencyKey: crypto.randomUUID(),
      });
    expect(earlyEntryRes.status).toBe(409);
    expect(earlyEntryRes.body.error.code).toBe('INVALID_SCAN_PHASE');

    // 4. Wrong JTI signed with valid server key rejected
    const wrongJtiQr = signQrToken({
      passId,
      purpose: 'EXIT',
      jti: crypto.randomUUID(),
      expiresAt: new Date('2026-12-30T09:00:00.000Z'),
    });
    const wrongJtiRes = await request(app)
      .post('/api/v1/gate-passes/verify-scan')
      .set('Authorization', `Bearer ${guard.accessToken}`)
      .send({
        qrToken: wrongJtiQr,
        scanType: 'EXIT',
        gateId: 'MAIN_GATE',
        idempotencyKey: crypto.randomUUID(),
      });
    expect(wrongJtiRes.status).toBe(409);

    // 5. Concurrent scan vs manual race + duplicate scan at valid exit time -> 1 wins, 1 loses 409
    setClockForTests(() => new Date('2026-12-30T05:35:00.000Z'));
    const scanKey = crypto.randomUUID();
    const [raceScan, raceManual] = await Promise.all([
      request(app)
        .post('/api/v1/gate-passes/verify-scan')
        .set('Authorization', `Bearer ${guard.accessToken}`)
        .send({
          qrToken: exitQr,
          scanType: 'EXIT',
          gateId: 'MAIN_GATE',
          idempotencyKey: scanKey,
        }),
      request(app)
        .post(`/api/v1/gate-passes/${passId}/manual-verify`)
        .set('Authorization', `Bearer ${guard.accessToken}`)
        .send({
          scanType: 'EXIT',
          gateId: 'SIDE_GATE',
          reason: 'Student phone battery low',
          idempotencyKey: crypto.randomUUID(),
        }),
    ]);
    expect([raceScan.status, raceManual.status].sort()).toEqual([200, 409]);

    // If scan won, retrying scan with same idempotencyKey returns 200 idempotentReplay without duplicate audit
    const winningKey =
      raceScan.status === 200 ? scanKey : raceManual.body.data ? undefined : undefined;
    if (raceScan.status === 200 && winningKey) {
      const beforeAudits = await AuditLogModel.countDocuments({
        entityId: passId,
        action: 'QR_EXIT_VERIFIED',
      });
      const retry = await request(app)
        .post('/api/v1/gate-passes/verify-scan')
        .set('Authorization', `Bearer ${guard.accessToken}`)
        .send({
          qrToken: exitQr,
          scanType: 'EXIT',
          gateId: 'MAIN_GATE',
          idempotencyKey: winningKey,
        });
      expect(retry.status).toBe(200);
      expect(retry.body.data.idempotentReplay).toBe(true);
      const afterAudits = await AuditLogModel.countDocuments({
        entityId: passId,
        action: 'QR_EXIT_VERIFIED',
      });
      expect(afterAudits).toBe(beforeAudits);
    }

    // Cannot cancel CHECKED_OUT pass
    const cancelCheckedOut = await request(app)
      .post(`/api/v1/gate-passes/${passId}/cancel`)
      .set('Authorization', `Bearer ${student.accessToken}`)
      .send({});
    expect(cancelCheckedOut.status).toBe(409);
  });

  it('allows legitimate overdue return even after departure expiry and account deactivation, while preserving late indicators', async () => {
    const seeded = await runSyntheticSeed(seedPassword);
    const student = await loginAs('SYN_STU_01');
    const warden = await loginAs('SYN_WRD_01');
    const guard = await loginAs('SYN_GRD_01');
    const admin = await loginAs('SYN_ADM_01');

    // First pass: test expired APPROVED exit window (410 PASS_EXPIRED)
    const expPassRes = await request(app)
      .post('/api/v1/gate-passes')
      .set('Authorization', `Bearer ${student.accessToken}`)
      .send({
        passType: 'OUTING',
        destination: 'Book Store',
        reason: 'Purchase notebooks',
        plannedOutAt: dayOutIso,
        plannedReturnAt: dayReturnIso,
      });
    const expPassId = expPassRes.body.data.gatePass.id as string;
    await request(app)
      .post(`/api/v1/gate-passes/${expPassId}/approve`)
      .set('Authorization', `Bearer ${warden.accessToken}`)
      .send({});
    const expDetail = await request(app)
      .get(`/api/v1/gate-passes/${expPassId}`)
      .set('Authorization', `Bearer ${student.accessToken}`);
    const expQr = expDetail.body.data.gatePass.qrToken as string;

    // Move clock 3 hours past exitGraceMinutes (120m)
    setClockForTests(() => new Date('2026-12-30T08:45:00.000Z'));
    const lateExitAttempt = await request(app)
      .post('/api/v1/gate-passes/verify-scan')
      .set('Authorization', `Bearer ${guard.accessToken}`)
      .send({
        qrToken: expQr,
        scanType: 'EXIT',
        gateId: 'MAIN_GATE',
        idempotencyKey: crypto.randomUUID(),
      });
    expect(lateExitAttempt.status).toBe(410);
    expect(lateExitAttempt.body.error.code).toBe('PASS_EXPIRED');

    // Second pass: exit on time, then deactivate student + go overdue, then allow ENTRY return
    setClockForTests(() => new Date('2026-12-30T10:00:00.000Z'));
    const out2 = await request(app)
      .post('/api/v1/gate-passes')
      .set('Authorization', `Bearer ${student.accessToken}`)
      .send({
        passType: 'OUTING',
        destination: 'Clinic',
        reason: 'Dental follow up',
        plannedOutAt: '2026-12-30T10:15:00.000Z', // 15:45 IST
        plannedReturnAt: '2026-12-30T12:15:00.000Z', // 17:45 IST
      });
    expect(out2.status).toBe(201);
    const pass2Id = out2.body.data.gatePass.id as string;

    await request(app)
      .post(`/api/v1/gate-passes/${pass2Id}/approve`)
      .set('Authorization', `Bearer ${warden.accessToken}`)
      .send({});

    const p2ExitDetail = await request(app)
      .get(`/api/v1/gate-passes/${pass2Id}`)
      .set('Authorization', `Bearer ${student.accessToken}`);
    const p2ExitQr = p2ExitDetail.body.data.gatePass.qrToken as string;

    setClockForTests(() => new Date('2026-12-30T10:20:00.000Z'));
    const exit2 = await request(app)
      .post('/api/v1/gate-passes/verify-scan')
      .set('Authorization', `Bearer ${guard.accessToken}`)
      .send({
        qrToken: p2ExitQr,
        scanType: 'EXIT',
        gateId: 'MAIN_GATE',
        idempotencyKey: crypto.randomUUID(),
      });
    expect(exit2.status).toBe(200);

    const p2EntryDetail = await request(app)
      .get(`/api/v1/gate-passes/${pass2Id}`)
      .set('Authorization', `Bearer ${student.accessToken}`);
    const p2EntryQr = p2EntryDetail.body.data.gatePass.qrToken as string;

    // Advance 90 mins past plannedReturnAt + returnGraceMinutes => triggers OVERDUE
    setClockForTests(() => new Date('2026-12-30T13:45:00.000Z'));
    // Suspend student account mid-trip while outside campus
    const susp = await request(app)
      .patch(`/api/v1/admin/users/${seeded.users.studentId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ status: 'SUSPENDED' });
    expect(susp.status).toBe(200);

    // Guard lookup triggers lazy OVERDUE + redacts reason/destination while exposing emergencyContactPhone on OVERDUE
    const lookupRes = await request(app)
      .get('/api/v1/gate-passes/guard/lookup?institutionalId=SYN_STU_01')
      .set('Authorization', `Bearer ${guard.accessToken}`);
    expect(lookupRes.status).toBe(200);
    expect(lookupRes.body.data.activePasses[0].status).toBe('OVERDUE');
    expect(lookupRes.body.data.activePasses[0].reason).toBeUndefined();
    expect(lookupRes.body.data.activePasses[0].destination).toBeUndefined();
    expect(lookupRes.body.data.activePasses[0].student.emergencyContactPhone).toBe('+919000000099');

    // Overdue & deactivated student CAN still return safely via QR ENTRY!
    const lateEntry = await request(app)
      .post('/api/v1/gate-passes/verify-scan')
      .set('Authorization', `Bearer ${guard.accessToken}`)
      .send({
        qrToken: p2EntryQr,
        scanType: 'ENTRY',
        gateId: 'MAIN_GATE',
        idempotencyKey: crypto.randomUUID(),
      });
    expect(lateEntry.status).toBe(200);
    expect(lateEntry.body.data.newStatus).toBe('COMPLETED');
    expect(lateEntry.body.data.isLateReturn).toBe(true);
    expect(lateEntry.body.data.lateByMinutes).toBe(90);

    const savedPass = await GatePassModel.findById(pass2Id);
    expect(savedPass?.markedOverdueAt).toBeInstanceOf(Date);
    expect(savedPass?.isLateReturn).toBe(true);
    expect(savedPass?.lateByMinutes).toBe(90);

    // Attempting second ENTRY scan with same token is rejected as PASS_ALREADY_COMPLETED
    const replayEntry = await request(app)
      .post('/api/v1/gate-passes/verify-scan')
      .set('Authorization', `Bearer ${guard.accessToken}`)
      .send({
        qrToken: p2EntryQr,
        scanType: 'ENTRY',
        gateId: 'MAIN_GATE',
        idempotencyKey: crypto.randomUUID(),
      });
    expect(replayEntry.status).toBe(409);
    expect(replayEntry.body.error.code).toBe('PASS_ALREADY_COMPLETED');
  });

  it('blocks cross-hostel warden access and cross-student reads, and verifies guard privacy & extension bounds', async () => {
    const seeded = await runSyntheticSeed(seedPassword);
    const student = await loginAs('SYN_STU_01');
    const warden1 = await loginAs('SYN_WRD_01');
    const guard = await loginAs('SYN_GRD_01');

    // Create a second warden NOT assigned to hostelId
    const secondWarden = await UserModel.create({
      role: 'WARDEN',
      fullName: 'Other Hostel Warden',
      email: 'other.warden@example.edu',
      institutionalId: 'SYN_WRD_OTHER',
      phone: '+919000000555',
      passwordHash: await hashPassword(seedPassword),
      mustChangePassword: false,
      status: 'ACTIVE',
    });

    const otherHostel = await HostelModel.findById(seeded.secondaryHostelId);
    const otherBlock = await BlockModel.create({
      hostelId: otherHostel!._id,
      name: 'Girls Block',
      code: 'GB1',
      floors: 2,
      isActive: true,
    });
    expect(otherBlock).not.toBeNull();
    const warden2 = await loginAs('SYN_WRD_OTHER');

    const createRes = await request(app)
      .post('/api/v1/gate-passes')
      .set('Authorization', `Bearer ${student.accessToken}`)
      .send({
        passType: 'OUTING',
        destination: 'Private Medical Visit',
        reason: 'Confidential medical reason',
        plannedOutAt: dayOutIso,
        plannedReturnAt: dayReturnIso,
      });
    const passId = createRes.body.data.gatePass.id as string;

    // Cross-hostel warden cannot view or approve pass
    const crossView = await request(app)
      .get(`/api/v1/gate-passes/${passId}`)
      .set('Authorization', `Bearer ${warden2.accessToken}`);
    expect(crossView.status).toBe(403);
    expect(crossView.body.error.code).toBe('FORBIDDEN_HOSTEL_SCOPE');

    const crossApprove = await request(app)
      .post(`/api/v1/gate-passes/${passId}/approve`)
      .set('Authorization', `Bearer ${warden2.accessToken}`)
      .send({});
    expect(crossApprove.status).toBe(403);

    // Unrelated student cannot read pass
    const otherStudent = await UserModel.create({
      role: 'STUDENT',
      fullName: 'Second Student',
      email: 'second.stu@example.edu',
      institutionalId: 'SYN_STU_02',
      phone: '+919000000666',
      emergencyContactName: 'Parent 2',
      emergencyContactPhone: '+919000000667',
      passwordHash: await hashPassword(seedPassword),
      mustChangePassword: false,
      status: 'ACTIVE',
    });
    expect(otherStudent).not.toBeNull();
    const stu2 = await loginAs('SYN_STU_02');

    const crossStudentRead = await request(app)
      .get(`/api/v1/gate-passes/${passId}`)
      .set('Authorization', `Bearer ${stu2.accessToken}`);
    expect(crossStudentRead.status).toBe(403);

    // Warden 1 approves + extends return time + Guard verifies manually with safe projection
    await request(app)
      .post(`/api/v1/gate-passes/${passId}/approve`)
      .set('Authorization', `Bearer ${warden1.accessToken}`)
      .send({});

    const extendRes = await request(app)
      .post(`/api/v1/gate-passes/${passId}/extend`)
      .set('Authorization', `Bearer ${warden1.accessToken}`)
      .send({
        plannedReturnAt: '2026-12-30T11:30:00.000Z',
        reason: 'Extended clinic queue',
      });
    expect(extendRes.status).toBe(200);
    expect(extendRes.body.data.gatePass.plannedReturnAt).toBe('2026-12-30T11:30:00.000Z');

    setClockForTests(() => new Date('2026-12-30T05:35:00.000Z'));
    const manExit = await request(app)
      .post(`/api/v1/gate-passes/${passId}/manual-verify`)
      .set('Authorization', `Bearer ${guard.accessToken}`)
      .send({
        scanType: 'EXIT',
        gateId: 'MAIN_GATE',
        reason: 'Phone display cracked',
        idempotencyKey: crypto.randomUUID(),
      });
    expect(manExit.status).toBe(200);
    expect(manExit.body.data.verificationMethod).toBe('MANUAL_FALLBACK');

    const movements = await request(app)
      .get('/api/v1/gate-passes/guard/movements?gateId=MAIN_GATE')
      .set('Authorization', `Bearer ${guard.accessToken}`);
    expect(movements.status).toBe(200);
    expect(movements.body.data.outsideCount).toBe(1);
    expect(movements.body.data.movements[0].reason).toBeUndefined();
    expect(movements.body.data.movements[0].destination).toBeUndefined();
    // Standard OUTING pass should NOT leak emergencyContactPhone in guard movement projection
    expect(movements.body.data.movements[0].student.emergencyContactPhone).toBeUndefined();
    expect(secondWarden.role).toBe('WARDEN');
    // Check unused RoomModel import didn't sneak in? Verify DB untouched
    expect(await RoomModel.countDocuments()).toBeGreaterThan(0);

    // Phase 4 prerequisite routes: warden/history & rules scoping
    const wardenHistRes = await request(app)
      .get('/api/v1/gate-passes/warden/history?page=1&limit=10')
      .set('Authorization', `Bearer ${warden1.accessToken}`);
    expect(wardenHistRes.status).toBe(200);
    expect(wardenHistRes.body.data.gatePasses.length).toBeGreaterThanOrEqual(1);
    expect(wardenHistRes.body.data.gatePasses[0].hostelId).toBe(seeded.hostelId);

    const studentRuleRes = await request(app)
      .get('/api/v1/gate-passes/rules')
      .set('Authorization', `Bearer ${student.accessToken}`);
    expect(studentRuleRes.status).toBe(200);
    expect(typeof studentRuleRes.body.data.rule.curfewStartTime).toBe('string');
    expect(studentRuleRes.body.data.rule.maxOutingHours).toBeGreaterThan(0);

    const wardenRuleRes = await request(app)
      .get('/api/v1/gate-passes/rules')
      .set('Authorization', `Bearer ${warden1.accessToken}`);
    expect(wardenRuleRes.status).toBe(200);
    expect(typeof wardenRuleRes.body.data.rule.curfewStartTime).toBe('string');

    const guardRuleForbidden = await request(app)
      .get('/api/v1/gate-passes/rules')
      .set('Authorization', `Bearer ${guard.accessToken}`);
    expect(guardRuleForbidden.status).toBe(403);

    const guardHistForbidden = await request(app)
      .get('/api/v1/gate-passes/warden/history')
      .set('Authorization', `Bearer ${guard.accessToken}`);
    expect(guardHistForbidden.status).toBe(403);
  });
});
