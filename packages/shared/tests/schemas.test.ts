import { createPassSchema, createUserSchema, manualVerifySchema, verifyScanSchema } from '../src';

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
      role: 'GUARD',
      fullName: 'Ramesh Singh',
      email: 'ramesh.guard@college.edu',
      institutionalId: 'GRD01',
      phone: '+919876543211',
      password: 'StrongPassword123',
    });
    expect(guard.role).toBe('GUARD');
  });
});
