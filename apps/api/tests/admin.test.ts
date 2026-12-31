import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/app';
import { runSyntheticSeed } from '../src/cli/seedDev';
import { AuditLogModel, RefreshTokenModel, RoomModel, StudentAllocationModel } from '../src/models';
import { hashPassword } from '../src/utils/password';
import { clearTestCollections, connectIsolatedTestDb, disconnectIsolatedTestDb } from './setup';

describe('CHGPS Phase 3A Admin Backend Prerequisites', () => {
  const app = createApp();
  const seedPassword = 'SyntheticTestPass123!';

  beforeAll(async () => {
    await connectIsolatedTestDb();
  });

  beforeEach(async () => {
    await clearTestCollections();
  });

  afterAll(async () => {
    await clearTestCollections();
    await disconnectIsolatedTestDb();
  });

  async function loginAs(identifier: string, password = seedPassword) {
    const res = await request(app).post('/api/v1/auth/login').send({
      identifier,
      password,
      deviceId: 'jest-admin-device',
    });
    expect(res.status).toBe(200);
    return res.body.data as { accessToken: string; refreshToken: string; user: { id: string } };
  }

  it('denies non-ADMIN roles across all /api/v1/admin endpoints and audits probes', async () => {
    await runSyntheticSeed(seedPassword);
    const student = await loginAs('SYN_STU_01');
    const warden = await loginAs('SYN_WRD_01');
    const guard = await loginAs('SYN_GRD_01');

    const unauth = await request(app).get('/api/v1/admin/hostels');
    expect(unauth.status).toBe(401);

    for (const token of [student.accessToken, warden.accessToken, guard.accessToken]) {
      const res = await request(app)
        .get('/api/v1/admin/hostels')
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    }

    const audits = await AuditLogModel.countDocuments({ action: 'UNAUTHORIZED_SCOPE_ATTEMPT' });
    expect(audits).toBeGreaterThanOrEqual(3);
  });

  it('fails closed with 503 REPLICA_SET_REQUIRED when replica set is unavailable for multi-doc operations', async () => {
    const seeded = await runSyntheticSeed(seedPassword);
    const admin = await loginAs('SYN_ADM_01');

    const adminClient = request(app);
    const stuRes = await adminClient
      .post('/api/v1/admin/users')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        role: 'STUDENT',
        fullName: 'Fail Closed Student',
        email: 'failclosed.stu@example.edu',
        institutionalId: 'FC_STU_01',
        phone: '+919000000333',
        emergencyContactName: 'Guardian FC',
        emergencyContactPhone: '+919000000334',
        password: 'StrongPassword123',
        mustChangePassword: false,
      });
    expect(stuRes.status).toBe(201);

    const adminDb = mongoose.connection.db!.admin();
    const rsSpy = jest.spyOn(adminDb, 'command').mockResolvedValueOnce({ ok: 1 });
    jest.spyOn(mongoose.connection.db!, 'admin').mockReturnValueOnce(adminDb);
    const allocRes = await adminClient
      .post('/api/v1/admin/allocations')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        studentId: stuRes.body.data.user.id,
        hostelId: seeded.hostelId,
        blockId: seeded.blockId,
        roomId: seeded.secondaryRoomId,
      });
    rsSpy.mockRestore();

    expect(allocRes.status).toBe(503);
    expect(allocRes.body.error.code).toBe('REPLICA_SET_REQUIRED');
  });

  it('manages hostel, block, room hierarchy, capacity guards, concurrent allocation, reassignment, and release', async () => {
    await runSyntheticSeed(seedPassword);
    const admin = await loginAs('SYN_ADM_01');

    const hostelRes = await request(app)
      .post('/api/v1/admin/hostels')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        name: 'Engineering PG Hostel',
        code: 'EPH1',
        genderPolicy: 'COED',
        gateCount: 2,
      });
    expect(hostelRes.status).toBe(201);
    const hostelId = hostelRes.body.data.hostel.id as string;

    const dupHostel = await request(app)
      .post('/api/v1/admin/hostels')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        name: 'Engineering PG Hostel Duplicate Name',
        code: 'EPH1',
        genderPolicy: 'COED',
        gateCount: 1,
      });
    expect(dupHostel.status).toBe(409);

    const blockRes = await request(app)
      .post(`/api/v1/admin/hostels/${hostelId}/blocks`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ name: 'North Wing', code: 'NW', floors: 3 });
    expect(blockRes.status).toBe(201);
    const blockId = blockRes.body.data.block.id as string;

    const roomARes = await request(app)
      .post(`/api/v1/admin/blocks/${blockId}/rooms`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ roomNumber: '201', floor: 2, capacity: 1 });
    expect(roomARes.status).toBe(201);
    const roomAId = roomARes.body.data.room.id as string;

    const roomBRes = await request(app)
      .post(`/api/v1/admin/blocks/${blockId}/rooms`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ roomNumber: '202', floor: 2, capacity: 2 });
    expect(roomBRes.status).toBe(201);
    const roomBId = roomBRes.body.data.room.id as string;

    // Create two students via admin endpoint
    const [u1Res, u2Res] = await Promise.all([
      request(app)
        .post('/api/v1/admin/users')
        .set('Authorization', `Bearer ${admin.accessToken}`)
        .send({
          role: 'STUDENT',
          fullName: 'Race Student One',
          email: 'race1@example.edu',
          institutionalId: 'RACE_01',
          phone: '+919000000401',
          emergencyContactName: 'Parent 1',
          emergencyContactPhone: '+919000000411',
          password: 'StrongPassword123',
          mustChangePassword: false,
        }),
      request(app)
        .post('/api/v1/admin/users')
        .set('Authorization', `Bearer ${admin.accessToken}`)
        .send({
          role: 'STUDENT',
          fullName: 'Race Student Two',
          email: 'race2@example.edu',
          institutionalId: 'RACE_02',
          phone: '+919000000402',
          emergencyContactName: 'Parent 2',
          emergencyContactPhone: '+919000000412',
          password: 'StrongPassword123',
          mustChangePassword: false,
        }),
    ]);
    expect(u1Res.status).toBe(201);
    expect(u2Res.status).toBe(201);
    expect(u1Res.body.data.user.passwordHash).toBeUndefined();

    const s1Id = u1Res.body.data.user.id as string;
    const s2Id = u2Res.body.data.user.id as string;

    // Concurrent allocation against capacity=1 room
    const [r1, r2] = await Promise.all([
      request(app)
        .post('/api/v1/admin/allocations')
        .set('Authorization', `Bearer ${admin.accessToken}`)
        .send({ studentId: s1Id, hostelId, blockId, roomId: roomAId }),
      request(app)
        .post('/api/v1/admin/allocations')
        .set('Authorization', `Bearer ${admin.accessToken}`)
        .send({ studentId: s2Id, hostelId, blockId, roomId: roomAId }),
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([201, 409]);

    const winningStudentId = r1.status === 201 ? s1Id : s2Id;
    const winningAllocId = (r1.status === 201 ? r1 : r2).body.data.allocation._id as string;

    // Occupied room cannot shrink below occupancy or deactivate
    const shrinkRes = await request(app)
      .patch(`/api/v1/admin/rooms/${roomAId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ capacity: 0 });
    expect(shrinkRes.status).toBe(422);

    const deactHostel = await request(app)
      .patch(`/api/v1/admin/hostels/${hostelId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ isActive: false });
    expect(deactHostel.status).toBe(409);
    expect(deactHostel.body.error.code).toBe('DEACTIVATION_BLOCKED');

    // Reassign to Room 202
    const reassignRes = await request(app)
      .post('/api/v1/admin/allocations/reassign')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ studentId: winningStudentId, hostelId, blockId, roomId: roomBId });
    expect(reassignRes.status).toBe(200);
    expect(reassignRes.body.data.allocation.roomNumber).toBe('202');

    const prevAlloc = await StudentAllocationModel.findById(winningAllocId);
    expect(prevAlloc?.isActive).toBe(false);
    expect(prevAlloc?.releasedAt).toBeInstanceOf(Date);

    // Release active allocation
    const releaseRes = await request(app)
      .post(`/api/v1/admin/allocations/${reassignRes.body.data.allocation._id}/release`)
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(releaseRes.status).toBe(200);
    expect(releaseRes.body.data.allocation.isActive).toBe(false);

    const roomB = await RoomModel.findById(roomBId);
    expect(roomB?.currentOccupancy).toBe(0);
  });

  it('prevents last active ADMIN lockout, revokes sessions on deactivation, and rejects mass assignment', async () => {
    const seeded = await runSyntheticSeed(seedPassword);
    const admin = await loginAs('SYN_ADM_01');
    const warden = await loginAs('SYN_WRD_01');

    // Cannot suspend or demote the sole active ADMIN
    const selfSuspend = await request(app)
      .patch(`/api/v1/admin/users/${seeded.users.adminId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ status: 'SUSPENDED' });
    expect(selfSuspend.status).toBe(409);
    expect(selfSuspend.body.error.code).toBe('LAST_ADMIN_LOCKOUT');

    const selfDemote = await request(app)
      .patch(`/api/v1/admin/users/${seeded.users.adminId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ role: 'WARDEN' });
    expect(selfDemote.status).toBe(409);
    expect(selfDemote.body.error.code).toBe('LAST_ADMIN_LOCKOUT');

    // Reject mass assignment of passwordHash / tokenVersion
    const massAssign = await request(app)
      .patch(`/api/v1/admin/users/${seeded.users.wardenId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ tokenVersion: 0, passwordHash: await hashPassword('Hacked123') });
    expect(massAssign.status).toBe(422);

    // Suspending warden revokes tokens and immediately invalidates active session
    const suspendWarden = await request(app)
      .patch(`/api/v1/admin/users/${seeded.users.wardenId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ status: 'SUSPENDED' });
    expect(suspendWarden.status).toBe(200);

    const activeTokens = await RefreshTokenModel.countDocuments({
      userId: seeded.users.wardenId,
      revokedAt: null,
    });
    expect(activeTokens).toBe(0);

    const meAfterSuspend = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${warden.accessToken}`);
    expect(meAfterSuspend.status).toBe(403);
    expect(meAfterSuspend.body.error.code).toBe('USER_INACTIVE');
  });

  it('manages rules, warden soft-unassignment, summary reports, and filtered redacted audit logs', async () => {
    const seeded = await runSyntheticSeed(seedPassword);
    const admin = await loginAs('SYN_ADM_01');

    // Upsert hostel rule + verify invalid blackout range rejection
    const badRule = await request(app)
      .put('/api/v1/admin/rules')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        hostelId: seeded.hostelId,
        blackoutDates: [
          {
            startDate: '2026-12-31T10:00:00.000Z',
            endDate: '2026-12-30T10:00:00.000Z',
            reason: 'Inverted blackout',
          },
        ],
      });
    expect(badRule.status).toBe(422);

    const goodRule = await request(app)
      .put('/api/v1/admin/rules')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        hostelId: seeded.hostelId,
        curfewStartTime: '22:00',
        curfewEndTime: '05:00',
        maxOutingHours: 10,
      });
    expect(goodRule.status).toBe(200);
    expect(goodRule.body.data.rule.curfewStartTime).toBe('22:00');

    // Soft unassign warden (historical row preserved)
    const listAssign = await request(app)
      .get(`/api/v1/admin/warden-assignments?hostelId=${seeded.hostelId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(listAssign.status).toBe(200);
    expect(listAssign.body.data.assignments).toHaveLength(1);

    const delAssign = await request(app)
      .delete(`/api/v1/admin/warden-assignments/${listAssign.body.data.assignments[0].id}`)
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(delAssign.status).toBe(200);
    expect(delAssign.body.data.assignment.isActive).toBe(false);

    // Summary & audit query
    const summaryRes = await request(app)
      .get('/api/v1/admin/reports/summary')
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(summaryRes.status).toBe(200);
    expect(summaryRes.body.data.summary.occupancyByHostel.length).toBeGreaterThanOrEqual(1);

    const auditRes = await request(app)
      .get('/api/v1/admin/audit-logs?action=RULE_UPDATED&page=1&limit=10')
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(auditRes.status).toBe(200);
    expect(auditRes.body.data.auditLogs.length).toBeGreaterThanOrEqual(1);
    expect(auditRes.body.meta.total).toBeGreaterThanOrEqual(1);

    // Phase 4 prerequisite: Admin paginated allocations list + RBAC check
    const allocListRes = await request(app)
      .get('/api/v1/admin/allocations?activeOnly=true&page=1&limit=10')
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(allocListRes.status).toBe(200);
    expect(Array.isArray(allocListRes.body.data.allocations)).toBe(true);
    expect(allocListRes.body.data.allocations.length).toBeGreaterThanOrEqual(1);
    expect(allocListRes.body.meta.total).toBeGreaterThanOrEqual(1);

    const guard = await loginAs('SYN_GRD_01');
    const guardAllocForbidden = await request(app)
      .get('/api/v1/admin/allocations')
      .set('Authorization', `Bearer ${guard.accessToken}`);
    expect(guardAllocForbidden.status).toBe(403);
  });
});
