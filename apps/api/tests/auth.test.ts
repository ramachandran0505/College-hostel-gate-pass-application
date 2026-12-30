import jwt from 'jsonwebtoken';
import request from 'supertest';
import { createApp } from '../src/app';
import { runSyntheticSeed } from '../src/cli/seedDev';
import { env } from '../src/config/env';
import { AuditLogModel, RefreshTokenModel, UserModel } from '../src/models';
import { updateUserAccountStatus } from '../src/services/auth.service';
import { hashPassword } from '../src/utils/password';
import { clearTestCollections, connectIsolatedTestDb, disconnectIsolatedTestDb } from './setup';

describe('CHGPS Phase 2 Authentication & Session Security', () => {
  const testPassword = 'SyntheticTestPass123!';
  const app = createApp({
    auth: {
      loginRateLimitMax: 50,
      loginRateLimitWindowMs: 60_000,
    },
  });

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

  it('rejects public registration endpoints (admin-provisioned only)', async () => {
    const regRes = await request(app).post('/api/v1/auth/register').send({
      email: 'attacker@college.edu',
      password: 'Password123',
    });
    expect(regRes.status).toBe(404);

    const signupRes = await request(app).post('/api/v1/auth/signup').send({});
    expect(signupRes.status).toBe(404);
  });

  it('authenticates via email or institutionalId and never exposes passwordHash', async () => {
    await runSyntheticSeed(testPassword);

    const byEmail = await request(app).post('/api/v1/auth/login').send({
      identifier: 'student.synthetic@example.edu',
      password: testPassword,
      deviceId: 'android-test-1',
    });
    expect(byEmail.status).toBe(200);
    expect(byEmail.body.success).toBe(true);
    expect(byEmail.body.data.accessToken).toBeDefined();
    expect(byEmail.body.data.refreshToken).toBeDefined();
    expect(byEmail.body.data.user.role).toBe('STUDENT');
    expect(byEmail.body.data.user.passwordHash).toBeUndefined();
    expect(byEmail.body.data.user.activeAllocation?.hostelCode).toBe('SYN_BH1');

    const byId = await request(app).post('/api/v1/auth/login').send({
      identifier: 'syn_wrd_01',
      password: testPassword,
      deviceId: 'android-test-2',
    });
    expect(byId.status).toBe(200);
    expect(byId.body.data.user.role).toBe('WARDEN');
    expect(byId.body.data.user.assignedHostels).toHaveLength(1);
  });

  it('returns generic 401 INVALID_CREDENTIALS for unknown user, bad password, and inactive account', async () => {
    const seeded = await runSyntheticSeed(testPassword);
    await UserModel.updateOne({ _id: seeded.users.guardId }, { $set: { status: 'SUSPENDED' } });

    const unknownRes = await request(app).post('/api/v1/auth/login').send({
      identifier: 'nobody@example.edu',
      password: testPassword,
      deviceId: 'dev-1',
    });
    const wrongPwRes = await request(app).post('/api/v1/auth/login').send({
      identifier: 'SYN_STU_01',
      password: 'WrongPassword99',
      deviceId: 'dev-1',
    });
    const suspendedRes = await request(app).post('/api/v1/auth/login').send({
      identifier: 'SYN_GRD_01',
      password: testPassword,
      deviceId: 'dev-1',
    });

    expect(unknownRes.status).toBe(401);
    expect(wrongPwRes.status).toBe(401);
    expect(suspendedRes.status).toBe(401);
    expect(unknownRes.body.error.code).toBe('INVALID_CREDENTIALS');
    expect(wrongPwRes.body.error.code).toBe('INVALID_CREDENTIALS');
    expect(suspendedRes.body.error.code).toBe('INVALID_CREDENTIALS');
    expect(unknownRes.body.error.message).toBe(wrongPwRes.body.error.message);
    expect(suspendedRes.body.error.message).toBe(wrongPwRes.body.error.message);
  });

  it('validates JWT algorithm, issuer, audience, and expiration strictly', async () => {
    const seeded = await runSyntheticSeed(testPassword);
    const loginRes = await request(app).post('/api/v1/auth/login').send({
      identifier: 'SYN_STU_01',
      password: testPassword,
      deviceId: 'dev-jwt',
    });
    expect(loginRes.status).toBe(200);

    const wrongIssuer = jwt.sign({ role: 'STUDENT', tokenVersion: 0 }, env.JWT_ACCESS_SECRET, {
      algorithm: 'HS256',
      subject: seeded.users.studentId,
      issuer: 'wrong-issuer',
      audience: env.JWT_AUDIENCE,
      expiresIn: 300,
    });
    const wrongAud = jwt.sign({ role: 'STUDENT', tokenVersion: 0 }, env.JWT_ACCESS_SECRET, {
      algorithm: 'HS256',
      subject: seeded.users.studentId,
      issuer: env.JWT_ISSUER,
      audience: 'wrong-audience',
      expiresIn: 300,
    });
    const expired = jwt.sign({ role: 'STUDENT', tokenVersion: 0 }, env.JWT_ACCESS_SECRET, {
      algorithm: 'HS256',
      subject: seeded.users.studentId,
      issuer: env.JWT_ISSUER,
      audience: env.JWT_AUDIENCE,
      expiresIn: -10,
    });

    for (const badToken of [wrongIssuer, wrongAud, expired, 'tampered.jwt.token']) {
      const res = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${badToken}`);
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    }
  });

  it('rotates refresh tokens atomically and detects replay/concurrent reuse attacks', async () => {
    await runSyntheticSeed(testPassword);

    // 1. Sequential rotation + explicit replay attack detection
    const seqLogin = await request(app).post('/api/v1/auth/login').send({
      identifier: 'SYN_STU_01',
      password: testPassword,
      deviceId: 'dev-seq',
    });
    const seqR0 = seqLogin.body.data.refreshToken as string;

    const seqRotate = await request(app).post('/api/v1/auth/refresh').send({
      refreshToken: seqR0,
      deviceId: 'dev-seq',
    });
    expect(seqRotate.status).toBe(200);
    const seqR1 = seqRotate.body.data.refreshToken as string;

    // Replay R0 -> triggers reuse detection and revokes family (including R1)
    const seqReplay = await request(app).post('/api/v1/auth/refresh').send({
      refreshToken: seqR0,
      deviceId: 'dev-seq',
    });
    expect(seqReplay.status).toBe(401);
    expect(seqReplay.body.error.code).toBe('REFRESH_TOKEN_REUSED');

    const seqAfterReplay = await request(app).post('/api/v1/auth/refresh').send({
      refreshToken: seqR1,
      deviceId: 'dev-seq',
    });
    expect(seqAfterReplay.status).toBe(401);

    // 2. Concurrent refresh race with the same token: at most 1 succeeds, >= 2 detect reuse,
    // and any rotated token issued during the race is invalidated by family revocation
    const raceLogin = await request(app).post('/api/v1/auth/login').send({
      identifier: 'SYN_STU_01',
      password: testPassword,
      deviceId: 'dev-rot',
    });
    const firstRefresh = raceLogin.body.data.refreshToken as string;

    const raceResponses = await Promise.all([
      request(app).post('/api/v1/auth/refresh').send({
        refreshToken: firstRefresh,
        deviceId: 'dev-rot',
      }),
      request(app).post('/api/v1/auth/refresh').send({
        refreshToken: firstRefresh,
        deviceId: 'dev-rot',
      }),
      request(app).post('/api/v1/auth/refresh').send({
        refreshToken: firstRefresh,
        deviceId: 'dev-rot',
      }),
    ]);

    const okCount = raceResponses.filter((r) => r.status === 200).length;
    const reuseCount = raceResponses.filter(
      (r) => r.status === 401 && r.body.error.code === 'REFRESH_TOKEN_REUSED',
    ).length;

    expect(okCount).toBeLessThanOrEqual(1);
    expect(reuseCount).toBeGreaterThanOrEqual(2);
    expect(okCount + reuseCount).toBe(3);

    const winner = raceResponses.find((r) => r.status === 200);
    if (winner) {
      const afterReuse = await request(app).post('/api/v1/auth/refresh').send({
        refreshToken: winner.body.data.refreshToken,
        deviceId: 'dev-rot',
      });
      expect(afterReuse.status).toBe(401);
    }

    const reuseAudit = await AuditLogModel.findOne({ action: 'TOKEN_REUSE_DETECTED' });
    expect(reuseAudit).not.toBeNull();
  });

  it('revokes sessions on logout, logout-all, and mid-session deactivation', async () => {
    const seeded = await runSyntheticSeed(testPassword);
    const devA = await request(app).post('/api/v1/auth/login').send({
      identifier: 'SYN_STU_01',
      password: testPassword,
      deviceId: 'dev-A',
    });
    const devB = await request(app).post('/api/v1/auth/login').send({
      identifier: 'SYN_STU_01',
      password: testPassword,
      deviceId: 'dev-B',
    });

    // Logout device A only -> device B still works
    const logoutA = await request(app)
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${devA.body.data.accessToken}`)
      .send({ refreshToken: devA.body.data.refreshToken });
    expect(logoutA.status).toBe(200);

    const refreshA = await request(app).post('/api/v1/auth/refresh').send({
      refreshToken: devA.body.data.refreshToken,
      deviceId: 'dev-A',
    });
    expect(refreshA.status).toBe(401);

    const refreshB = await request(app).post('/api/v1/auth/refresh').send({
      refreshToken: devB.body.data.refreshToken,
      deviceId: 'dev-B',
    });
    expect(refreshB.status).toBe(200);

    // Logout-all invalidates both access (tokenVersion) and refresh tokens
    const logoutAll = await request(app)
      .post('/api/v1/auth/logout-all')
      .set('Authorization', `Bearer ${refreshB.body.data.accessToken}`);
    expect(logoutAll.status).toBe(200);

    const meAfterLogoutAll = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${refreshB.body.data.accessToken}`);
    expect(meAfterLogoutAll.status).toBe(401);

    // Mid-session deactivation immediately returns 403 USER_INACTIVE
    const devC = await request(app).post('/api/v1/auth/login').send({
      identifier: 'SYN_STU_01',
      password: testPassword,
      deviceId: 'dev-C',
    });
    await updateUserAccountStatus({
      targetUserId: seeded.users.studentId,
      status: 'SUSPENDED',
      actorId: seeded.users.adminId,
      actorRole: 'ADMIN',
    });

    const meAfterSuspend = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${devC.body.data.accessToken}`);
    expect(meAfterSuspend.status).toBe(403);
    expect(meAfterSuspend.body.error.code).toBe('USER_INACTIVE');

    const refreshAfterSuspend = await request(app).post('/api/v1/auth/refresh').send({
      refreshToken: devC.body.data.refreshToken,
      deviceId: 'dev-C',
    });
    expect(refreshAfterSuspend.status).toBe(403);
    expect(refreshAfterSuspend.body.error.code).toBe('USER_INACTIVE');
  });

  it('enforces forced temporary password change and revokes prior sessions on change', async () => {
    const tempPassword = 'TempPassword123!';
    const newPassword = 'UpdatedStrongPassword99!';
    const tempUser = await UserModel.create({
      role: 'SECURITY_GUARD',
      fullName: 'Temp Guard',
      email: 'temp.guard@example.edu',
      institutionalId: 'SYN_TMP_01',
      phone: '+919111111111',
      passwordHash: await hashPassword(tempPassword),
      mustChangePassword: true,
      status: 'ACTIVE',
    });

    const loginRes = await request(app).post('/api/v1/auth/login').send({
      identifier: 'SYN_TMP_01',
      password: tempPassword,
      deviceId: 'dev-temp',
    });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.data.user.mustChangePassword).toBe(true);

    const blockedRbac = await request(app)
      .post('/api/v1/rbac/guard/gate-context')
      .set('Authorization', `Bearer ${loginRes.body.data.accessToken}`)
      .send({ gateId: 'MAIN_GATE' });
    expect(blockedRbac.status).toBe(403);
    expect(blockedRbac.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');

    const wrongCur = await request(app)
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${loginRes.body.data.accessToken}`)
      .send({ currentPassword: 'WrongCurrentPassword1', newPassword });
    expect(wrongCur.status).toBe(401);

    const changeRes = await request(app)
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${loginRes.body.data.accessToken}`)
      .send({ currentPassword: tempPassword, newPassword });
    expect(changeRes.status).toBe(200);
    expect(changeRes.body.data.user.mustChangePassword).toBe(false);

    // Prior access & refresh tokens are revoked
    const oldAccessCheck = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${loginRes.body.data.accessToken}`);
    expect(oldAccessCheck.status).toBe(401);

    const activeTokens = await RefreshTokenModel.find({ userId: tempUser._id, revokedAt: null });
    expect(activeTokens).toHaveLength(1);

    // New access token works on guard endpoint
    const unblocked = await request(app)
      .post('/api/v1/rbac/guard/gate-context')
      .set('Authorization', `Bearer ${changeRes.body.data.accessToken}`)
      .send({ gateId: 'MAIN_GATE' });
    expect(unblocked.status).toBe(200);
  });

  it('enforces login rate limiting (429 RATE_LIMITED)', async () => {
    const rateLimitedApp = createApp({
      auth: {
        loginRateLimitMax: 5,
        loginRateLimitWindowMs: 60_000,
      },
    });
    await runSyntheticSeed(testPassword);

    for (let i = 0; i < 5; i += 1) {
      const res = await request(rateLimitedApp).post('/api/v1/auth/login').send({
        identifier: 'SYN_RATE_USER',
        password: 'WrongPassword1',
        deviceId: 'dev-rl',
      });
      expect(res.status).toBe(401);
    }

    const throttled = await request(rateLimitedApp).post('/api/v1/auth/login').send({
      identifier: 'SYN_RATE_USER',
      password: 'WrongPassword1',
      deviceId: 'dev-rl',
    });
    expect(throttled.status).toBe(429);
    expect(throttled.body.error.code).toBe('RATE_LIMITED');
  });
});
