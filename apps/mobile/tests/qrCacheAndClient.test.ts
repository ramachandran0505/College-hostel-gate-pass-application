import type { GatePassDto } from '@chgps/shared';
import * as SecureStore from 'expo-secure-store';
import { apiRequestWithMeta, setSessionInvalidListener } from '../src/api/client';
import {
  clearAllCachedPasses,
  getCachedPassesForUser,
  getGuardPreferredGate,
  saveGuardPreferredGate,
  syncAuthorizedPassCacheForUser,
} from '../src/auth/qrCache';
import {
  clearSessionTokens,
  getAccessTokenInMemory,
  saveStoredRefreshToken,
  setAccessTokenInMemory,
} from '../src/auth/tokenStorage';

const mockReset = (SecureStore as unknown as { __resetSecureStoreMock: () => void })
  .__resetSecureStoreMock;

function buildSamplePass(overrides: Partial<GatePassDto> = {}): GatePassDto {
  return {
    id: 'pass-1',
    passCode: 'GP-1001',
    studentId: 'stu-1',
    studentName: 'Aarav Test',
    studentRollNumber: 'SYN2026001',
    hostelId: 'h-1',
    hostelCode: 'BH1',
    hostelName: 'Boys Hostel 1',
    blockId: 'b-1',
    blockCode: 'A',
    roomId: 'r-1',
    roomNumber: '101',
    passType: 'OUTING',
    status: 'APPROVED',
    priority: 'NORMAL',
    isLateReturn: false,
    lateByMinutes: 0,
    destination: 'Library',
    reason: 'Reference books',
    plannedOutAt: '2026-12-30T10:00:00.000Z',
    plannedReturnAt: '2026-12-30T14:00:00.000Z',
    createdAt: '2026-12-30T08:00:00.000Z',
    updatedAt: '2026-12-30T08:05:00.000Z',
    qrToken: 'v1.exitTokenPayload.hmac',
    ...overrides,
  };
}

describe('Offline QR Account Isolation & Single-Flight Refresh Client', () => {
  beforeEach(async () => {
    mockReset();
    await clearSessionTokens();
    setSessionInvalidListener(null);
  });

  test('caches only authorized passes per user, isolates accounts, and wipes cleanly on logout', async () => {
    await syncAuthorizedPassCacheForUser('stu-1', [
      buildSamplePass({ id: 'p1', studentId: 'stu-1', status: 'APPROVED', qrToken: 'v1.exit.1' }),
      buildSamplePass({ id: 'p2', studentId: 'stu-1', status: 'PENDING', qrToken: null }),
      buildSamplePass({ id: 'p3', studentId: 'stu-2', status: 'APPROVED', qrToken: 'v1.other.2' }),
    ]);

    const stu1Cache = await getCachedPassesForUser('stu-1');
    const stu2Cache = await getCachedPassesForUser('stu-2');
    expect(stu1Cache).toHaveLength(1);
    expect(stu1Cache[0]?.passId).toBe('p1');
    expect(stu1Cache[0]?.qrPurpose).toBe('EXIT');
    expect(stu2Cache).toHaveLength(0);

    await syncAuthorizedPassCacheForUser('stu-2', [
      buildSamplePass({
        id: 'p3',
        studentId: 'stu-2',
        status: 'CHECKED_OUT',
        qrToken: 'v1.entry.3',
      }),
    ]);
    const stu2CacheAfter = await getCachedPassesForUser('stu-2');
    expect(stu2CacheAfter[0]?.qrPurpose).toBe('ENTRY');

    await clearAllCachedPasses();
    expect(await getCachedPassesForUser('stu-1')).toHaveLength(0);
    expect(await getCachedPassesForUser('stu-2')).toHaveLength(0);

    await saveGuardPreferredGate('guard-1', 'NORTH_GATE');
    expect(await getGuardPreferredGate('guard-1')).toBe('NORTH_GATE');
    expect(await getGuardPreferredGate('guard-2')).toBe('MAIN_GATE');
  });

  test('coordinates concurrent 401 responses into a single /auth/refresh flight', async () => {
    setAccessTokenInMemory('expired-jwt');
    await saveStoredRefreshToken('rt-initial-secret');

    let refreshCallCount = 0;
    const originalFetch = globalThis.fetch;

    globalThis.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/auth/refresh')) {
        refreshCallCount += 1;
        await new Promise((r) => setTimeout(r, 25));
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              accessToken: 'fresh-jwt',
              refreshToken: 'rt-rotated-secret',
              user: { id: 'stu-1' },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      const authHeader = (init?.headers as Record<string, string> | undefined)?.Authorization;
      if (authHeader === 'Bearer expired-jwt') {
        return new Response(
          JSON.stringify({
            success: false,
            error: { code: 'UNAUTHORIZED', message: 'Token expired' },
          }),
          { status: 401, headers: { 'Content-Type': 'application/json' } },
        );
      }

      return new Response(
        JSON.stringify({
          success: true,
          data: { ok: true },
          meta: { timestamp: '2026-12-30T10:00:00.000Z' },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as typeof fetch;

    try {
      const [r1, r2, r3] = await Promise.all([
        apiRequestWithMeta<{ ok: boolean }>('/gate-passes/mine'),
        apiRequestWithMeta<{ ok: boolean }>('/me/notifications'),
        apiRequestWithMeta<{ ok: boolean }>('/gate-passes/rules'),
      ]);

      expect(r1.data.ok).toBe(true);
      expect(r2.data.ok).toBe(true);
      expect(r3.data.ok).toBe(true);
      expect(refreshCallCount).toBe(1);
      expect(getAccessTokenInMemory()).toBe('fresh-jwt');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
