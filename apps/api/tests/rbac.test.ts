import request from 'supertest';
import { createApp } from '../src/app';
import { runSyntheticSeed } from '../src/cli/seedDev';
import { AuditLogModel, UserModel } from '../src/models';
import { hashPassword } from '../src/utils/password';
import { clearTestCollections, connectIsolatedTestDb, disconnectIsolatedTestDb } from './setup';

describe('CHGPS Phase 2 RBAC & Scoping Matrix', () => {
  const testPassword = 'SyntheticTestPass123!';
  const app = createApp();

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

  async function loginAs(identifier: string): Promise<string> {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({
        identifier,
        password: testPassword,
        deviceId: `dev-${identifier}`,
      });
    expect(res.status).toBe(200);
    return res.body.data.accessToken as string;
  }

  it('denies unauthenticated requests by default (401)', async () => {
    const adminRes = await request(app).get('/api/v1/rbac/admin-only');
    const studentRes = await request(app).get(
      '/api/v1/rbac/students/677000000000000000000001/scope',
    );
    const wardenRes = await request(app).get(
      '/api/v1/rbac/hostels/677000000000000000000002/warden-scope',
    );
    const guardRes = await request(app)
      .post('/api/v1/rbac/guard/gate-context')
      .send({ gateId: 'MAIN_GATE' });

    expect(adminRes.status).toBe(401);
    expect(studentRes.status).toBe(401);
    expect(wardenRes.status).toBe(401);
    expect(guardRes.status).toBe(401);
  });

  it('enforces role boundaries across ADMIN, STUDENT, WARDEN, and SECURITY_GUARD', async () => {
    const seeded = await runSyntheticSeed(testPassword);
    const [adminToken, studentToken, wardenToken, guardToken] = await Promise.all([
      loginAs('SYN_ADM_01'),
      loginAs('SYN_STU_01'),
      loginAs('SYN_WRD_01'),
      loginAs('SYN_GRD_01'),
    ]);

    // Admin endpoint
    expect(
      (
        await request(app)
          .get('/api/v1/rbac/admin-only')
          .set('Authorization', `Bearer ${adminToken}`)
      ).status,
    ).toBe(200);
    for (const token of [studentToken, wardenToken, guardToken]) {
      const res = await request(app)
        .get('/api/v1/rbac/admin-only')
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    }

    // Student ownership (IDOR prevention)
    const otherStudent = await UserModel.create({
      role: 'STUDENT',
      fullName: 'Other Student',
      email: 'other.stu@example.edu',
      institutionalId: 'SYN_STU_02',
      phone: '+919000000008',
      emergencyContactName: 'Guardian',
      emergencyContactPhone: '+919000000088',
      passwordHash: await hashPassword(testPassword),
      mustChangePassword: false,
      status: 'ACTIVE',
    });

    const ownStudentScope = await request(app)
      .get(`/api/v1/rbac/students/${seeded.users.studentId}/scope`)
      .set('Authorization', `Bearer ${studentToken}`);
    expect(ownStudentScope.status).toBe(200);

    const idorAttempt = await request(app)
      .get(`/api/v1/rbac/students/${String(otherStudent._id)}/scope`)
      .set('Authorization', `Bearer ${studentToken}`);
    expect(idorAttempt.status).toBe(403);

    const adminReadsStudent = await request(app)
      .get(`/api/v1/rbac/students/${String(otherStudent._id)}/scope`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminReadsStudent.status).toBe(200);

    // Warden hostel assignment scope (cross-hostel prevention)
    const assignedHostelRes = await request(app)
      .get(`/api/v1/rbac/hostels/${seeded.hostelId}/warden-scope`)
      .set('Authorization', `Bearer ${wardenToken}`);
    expect(assignedHostelRes.status).toBe(200);

    const crossHostelRes = await request(app)
      .get(`/api/v1/rbac/hostels/${seeded.secondaryHostelId}/warden-scope`)
      .set('Authorization', `Bearer ${wardenToken}`);
    expect(crossHostelRes.status).toBe(403);
    expect(crossHostelRes.body.error.code).toBe('FORBIDDEN_HOSTEL_SCOPE');

    const guardOnWardenRes = await request(app)
      .get(`/api/v1/rbac/hostels/${seeded.hostelId}/warden-scope`)
      .set('Authorization', `Bearer ${guardToken}`);
    expect(guardOnWardenRes.status).toBe(403);

    // Security Guard campus-wide gateId validation
    const guardMainGate = await request(app)
      .post('/api/v1/rbac/guard/gate-context')
      .set('Authorization', `Bearer ${guardToken}`)
      .send({ gateId: 'MAIN_GATE' });
    expect(guardMainGate.status).toBe(200);
    expect(guardMainGate.body.data.scope).toBe('CAMPUS_WIDE');

    const guardBackGate = await request(app)
      .post('/api/v1/rbac/guard/gate-context')
      .set('Authorization', `Bearer ${guardToken}`)
      .send({ gateId: 'SOUTH_GATE_2' });
    expect(guardBackGate.status).toBe(200);

    const wardenOnGuardRoute = await request(app)
      .post('/api/v1/rbac/guard/gate-context')
      .set('Authorization', `Bearer ${wardenToken}`)
      .send({ gateId: 'MAIN_GATE' });
    expect(wardenOnGuardRoute.status).toBe(403);

    const unauthorizedAudits = await AuditLogModel.countDocuments({
      action: 'UNAUTHORIZED_SCOPE_ATTEMPT',
    });
    expect(unauthorizedAudits).toBeGreaterThanOrEqual(4);
  });

  it('rejects mass assignment, privilege escalation fields, and invalid ObjectIds', async () => {
    await runSyntheticSeed(testPassword);
    const adminToken = await loginAs('SYN_ADM_01');
    const guardToken = await loginAs('SYN_GRD_01');

    // Mass assignment on login (injected role/status rejected by strict Zod schema)
    const massAssignLogin = await request(app).post('/api/v1/auth/login').send({
      identifier: 'SYN_STU_01',
      password: testPassword,
      deviceId: 'dev-mass',
      role: 'ADMIN',
      status: 'ACTIVE',
    });
    expect(massAssignLogin.status).toBe(422);
    expect(massAssignLogin.body.error.code).toBe('VALIDATION_ERROR');

    // Mass assignment on guard gate-context
    const massAssignGuard = await request(app)
      .post('/api/v1/rbac/guard/gate-context')
      .set('Authorization', `Bearer ${guardToken}`)
      .send({ gateId: 'MAIN_GATE', role: 'ADMIN' });
    expect(massAssignGuard.status).toBe(422);

    // Invalid ObjectId rejected cleanly with 400 INVALID_OBJECT_ID
    const badObjectId = await request(app)
      .get('/api/v1/rbac/students/not-an-object-id/scope')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(badObjectId.status).toBe(400);
    expect(badObjectId.body.error.code).toBe('INVALID_OBJECT_ID');
  });
});
