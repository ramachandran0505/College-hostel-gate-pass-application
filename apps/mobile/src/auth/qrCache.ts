import type { GatePassDto } from '@chgps/shared';
import * as SecureStore from 'expo-secure-store';

const QR_CACHE_KEY_PREFIX = 'chgps_qr_cache_v2_';
const QR_CACHE_INDEX_KEY = 'chgps_qr_cache_users_v2';
const GUARD_GATE_KEY_PREFIX = 'chgps_guard_gate_v1_';
const PUSH_OPT_IN_KEY_PREFIX = 'chgps_push_consent_v1_';
const PUSH_TOKEN_KEY_PREFIX = 'chgps_push_token_v1_';

export interface CachedAuthorizedPass {
  userId: string;
  passId: string;
  passCode: string;
  passType: GatePassDto['passType'];
  status: GatePassDto['status'];
  studentName: string;
  studentRollNumber: string;
  hostelCode: string;
  roomNumber: string;
  plannedOutAt: string;
  plannedReturnAt: string;
  exitWindowEnd?: string | null;
  overdueAt?: string | null;
  qrToken: string;
  qrPurpose: 'EXIT' | 'ENTRY';
  cachedAt: string;
}

async function readIndexUsers(): Promise<string[]> {
  try {
    const raw = await SecureStore.getItemAsync(QR_CACHE_INDEX_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

async function recordIndexUser(userId: string): Promise<void> {
  const existing = await readIndexUsers();
  if (!existing.includes(userId)) {
    await SecureStore.setItemAsync(QR_CACHE_INDEX_KEY, JSON.stringify([...existing, userId]), {
      keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    });
  }
}

/**
 * Caches authorized QR passes scoped strictly to `userId` in Android Keystore via SecureStore.
 * Never caches passes without a valid qrToken.
 */
export async function syncAuthorizedPassCacheForUser(
  userId: string,
  passes: GatePassDto[],
): Promise<CachedAuthorizedPass[]> {
  const eligible = passes.filter(
    (p) =>
      p.studentId === userId &&
      Boolean(p.qrToken) &&
      (p.status === 'APPROVED' || p.status === 'CHECKED_OUT' || p.status === 'OVERDUE'),
  );

  const nowIso = new Date().toISOString();
  const payload: CachedAuthorizedPass[] = eligible.map((p) => ({
    userId,
    passId: p.id,
    passCode: p.passCode,
    passType: p.passType,
    status: p.status,
    studentName: p.studentName,
    studentRollNumber: p.studentRollNumber,
    hostelCode: p.hostelCode,
    roomNumber: p.roomNumber,
    plannedOutAt: p.plannedOutAt,
    plannedReturnAt: p.plannedReturnAt,
    exitWindowEnd: p.exitWindowEnd ?? null,
    overdueAt: p.overdueAt ?? null,
    qrToken: p.qrToken!,
    qrPurpose: p.status === 'APPROVED' ? 'EXIT' : 'ENTRY',
    cachedAt: nowIso,
  }));

  await recordIndexUser(userId);
  await SecureStore.setItemAsync(`${QR_CACHE_KEY_PREFIX}${userId}`, JSON.stringify(payload), {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
  return payload;
}

export async function upsertSingleCachedPassForUser(
  userId: string,
  pass: GatePassDto,
): Promise<void> {
  if (pass.studentId !== userId) return;
  const current = await getCachedPassesForUser(userId);
  const filtered = current.filter((item) => item.passId !== pass.id);
  if (
    pass.qrToken &&
    (pass.status === 'APPROVED' || pass.status === 'CHECKED_OUT' || pass.status === 'OVERDUE')
  ) {
    filtered.unshift({
      userId,
      passId: pass.id,
      passCode: pass.passCode,
      passType: pass.passType,
      status: pass.status,
      studentName: pass.studentName,
      studentRollNumber: pass.studentRollNumber,
      hostelCode: pass.hostelCode,
      roomNumber: pass.roomNumber,
      plannedOutAt: pass.plannedOutAt,
      plannedReturnAt: pass.plannedReturnAt,
      exitWindowEnd: pass.exitWindowEnd ?? null,
      overdueAt: pass.overdueAt ?? null,
      qrToken: pass.qrToken,
      qrPurpose: pass.status === 'APPROVED' ? 'EXIT' : 'ENTRY',
      cachedAt: new Date().toISOString(),
    });
  }
  await recordIndexUser(userId);
  await SecureStore.setItemAsync(`${QR_CACHE_KEY_PREFIX}${userId}`, JSON.stringify(filtered), {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
}

export async function getCachedPassesForUser(userId: string): Promise<CachedAuthorizedPass[]> {
  try {
    const raw = await SecureStore.getItemAsync(`${QR_CACHE_KEY_PREFIX}${userId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is CachedAuthorizedPass =>
        Boolean(item) &&
        item.userId === userId &&
        typeof item.qrToken === 'string' &&
        item.qrToken.length > 0,
    );
  } catch {
    return [];
  }
}

export async function clearAllCachedPasses(): Promise<void> {
  const users = await readIndexUsers();
  await Promise.all(users.map((id) => SecureStore.deleteItemAsync(`${QR_CACHE_KEY_PREFIX}${id}`)));
  await SecureStore.deleteItemAsync(QR_CACHE_INDEX_KEY);
}

export async function getGuardPreferredGate(userId: string): Promise<string> {
  const stored = await SecureStore.getItemAsync(`${GUARD_GATE_KEY_PREFIX}${userId}`);
  return stored && /^[A-Z0-9_]{2,64}$/.test(stored) ? stored : 'MAIN_GATE';
}

export async function saveGuardPreferredGate(userId: string, gateId: string): Promise<void> {
  await SecureStore.setItemAsync(`${GUARD_GATE_KEY_PREFIX}${userId}`, gateId, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
}

export async function getStoredPushConsent(
  userId: string,
): Promise<{ enabled: boolean; token: string | null }> {
  const [enabledRaw, token] = await Promise.all([
    SecureStore.getItemAsync(`${PUSH_OPT_IN_KEY_PREFIX}${userId}`),
    SecureStore.getItemAsync(`${PUSH_TOKEN_KEY_PREFIX}${userId}`),
  ]);
  return { enabled: enabledRaw === 'true', token: token ?? null };
}

export async function savePushConsent(
  userId: string,
  enabled: boolean,
  token: string | null,
): Promise<void> {
  await SecureStore.setItemAsync(`${PUSH_OPT_IN_KEY_PREFIX}${userId}`, String(enabled), {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
  if (token) {
    await SecureStore.setItemAsync(`${PUSH_TOKEN_KEY_PREFIX}${userId}`, token, {
      keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    });
  } else {
    await SecureStore.deleteItemAsync(`${PUSH_TOKEN_KEY_PREFIX}${userId}`);
  }
}

export async function clearPushConsentForUser(userId: string): Promise<void> {
  await Promise.all([
    SecureStore.deleteItemAsync(`${PUSH_OPT_IN_KEY_PREFIX}${userId}`),
    SecureStore.deleteItemAsync(`${PUSH_TOKEN_KEY_PREFIX}${userId}`),
  ]);
}
