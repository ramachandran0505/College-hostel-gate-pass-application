import {
  bootstrapAdminSchema,
  changePasswordSchema,
  createPassSchema,
  createUserSchema,
  gateIdSchema,
  manualVerifySchema,
  reassignStudentSchema,
  verifyScanSchema,
} from '../src';

describe('Shared Zod Schemas', () => {
  it('validates createPassSchema when plannedReturnAt is after plannedOutAt', () => {
    const parsed = createPassSchema.parse({
      passType: 'OUTING',
      destination: 'City Library',
      reason: 'Reference books for MCA project',
      plannedOutAt: '2026-12-30T10:00:00.000Z',
      plannedReturnAt: '2026-12-30T14:00:00.000Z',
    });
    expect(parsed.passType).toBe('OUTING');
  });

  it('rejects createPassSchema when plannedReturnAt <= plannedOutAt or unknown fields exist', () => {
    expect(() =>
      createPassSchema.parse({
        passType: 'OUTING',
        destination: 'Market',
        reason: 'Shopping',
        plannedOutAt: '2026-12-30T14:00:00.000Z',
        plannedReturnAt: '2026-12-30T12:00:00.000Z',
      }),
    ).toThrow();

    expect(() =>
      createPassSchema.parse({
        passType: 'OUTING',
        destination: 'Market',
        reason: 'Shopping',
        plannedOutAt: '2026-12-30T10:00:00.000Z',
        plannedReturnAt: '2026-12-30T12:00:00.000Z',
        extraField: 'injected',
      }),
    ).toThrow();
  });

  it('requires gateId and UUID idempotencyKey on verifyScanSchema and manualVerifySchema', () => {
    const validScan = verifyScanSchema.parse({
      qrToken: 'chgps.v1.payload.signature1234',
      scanType: 'EXIT',
      gateId: 'MAIN_GATE',
      idempotencyKey: '550e8400-e29b-41d4-a716-446655440000',
    });
    expect(validScan.gateId).toBe('MAIN_GATE');

    expect(() =>
      manualVerifySchema.parse({
        scanType: 'ENTRY',
        gateId: 'MAIN_GATE',
        reason: 'Phone battery dead',
        idempotencyKey: 'not-a-uuid',
      }),
    ).toThrow();
  });

  it('requires emergency contacts only for STUDENT role in createUserSchema', () => {
    expect(() =>
      createUserSchema.parse({
        role: 'STUDENT',
        fullName: 'Arun Kumar',
        email: 'arun@college.edu',
        institutionalId: 'MCA2501',
        phone: '+919876543210',
        password: 'StrongPassword123',
      }),
    ).toThrow();

    const guard = createUserSchema.parse({
      role: 'SECURITY_GUARD',
      fullName: 'Ramesh Singh',
      email: 'ramesh.guard@college.edu',
      institutionalId: 'GRD01',
      phone: '+919876543211',
      password: 'StrongPassword123',
    });
    expect(guard.role).toBe('SECURITY_GUARD');
    expect(guard.mustChangePassword).toBe(true);
  });

  it('validates bootstrapAdminSchema, gateIdSchema, changePasswordSchema, and reassignStudentSchema', () => {
    expect(() =>
      bootstrapAdminSchema.parse({
        fullName: 'Campus Admin',
        email: 'admin@college.edu',
        institutionalId: 'ADM01',
        phone: '+919876543210',
        password: 'weak',
      }),
    ).toThrow();

    const admin = bootstrapAdminSchema.parse({
      fullName: 'Campus Admin',
      email: 'ADMIN@college.edu',
      institutionalId: 'adm01',
      phone: '+919876543210',
      password: 'VeryStrongPassword99',
    });
    expect(admin.email).toBe('admin@college.edu');
    expect(admin.institutionalId).toBe('ADM01');

    expect(gateIdSchema.parse('MAIN_GATE')).toBe('MAIN_GATE');
    expect(() => gateIdSchema.parse('main-gate')).toThrow();

    expect(() =>
      changePasswordSchema.parse({
        currentPassword: 'SamePassword1',
        newPassword: 'SamePassword1',
      }),
    ).toThrow();

    expect(() =>
      changePasswordSchema.parse({
        currentPassword: 'OldPassword1',
        newPassword: 'alllowercase1',
      }),
    ).toThrow();

    const reassigned = reassignStudentSchema.parse({
      studentId: '677000000000000000000001',
      hostelId: '677000000000000000000002',
      blockId: '677000000000000000000003',
      roomId: '677000000000000000000004',
    });
    expect(reassigned.roomId).toBe('677000000000000000000004');

    expect(() =>
      verifyScanSchema.parse({
        qrToken: 'chgps.v1.payload.signature1234',
        scanType: 'EXIT',
        gateId: 'invalid-gate',
        idempotencyKey: '550e8400-e29b-41d4-a716-446655440000',
      }),
    ).toThrow();
  });
});
