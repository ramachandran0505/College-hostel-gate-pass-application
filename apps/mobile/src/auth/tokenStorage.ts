import * as SecureStore from 'expo-secure-store';

const REFRESH_TOKEN_KEY = 'chgps_refresh_token_v1';
const DEVICE_ID_KEY = 'chgps_device_id_v1';

// Access token lives strictly in memory and is never persisted to disk.
let memoryAccessToken: string | null = null;

export function getAccessTokenInMemory(): string | null {
  return memoryAccessToken;
}

export function setAccessTokenInMemory(token: string | null): void {
  memoryAccessToken = token;
}

function generateClientDeviceId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  const ts = Date.now().toString(36);
  return `android_${ts}_${rand}`;
}

export async function getOrCreateDeviceId(): Promise<string> {
  const existing = await SecureStore.getItemAsync(DEVICE_ID_KEY);
  if (existing && existing.length >= 4) {
    return existing;
  }
  const created = generateClientDeviceId();
  await SecureStore.setItemAsync(DEVICE_ID_KEY, created, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
  return created;
}

export async function getStoredRefreshToken(): Promise<string | null> {
  return SecureStore.getItemAsync(REFRESH_TOKEN_KEY);
}

export async function saveStoredRefreshToken(refreshToken: string): Promise<void> {
  await SecureStore.setItemAsync(REFRESH_TOKEN_KEY, refreshToken, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
}

export async function clearSessionTokens(): Promise<void> {
  memoryAccessToken = null;
  await SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY);
}
