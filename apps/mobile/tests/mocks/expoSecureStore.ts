const memoryBacking = new Map<string, string>();

export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 1;

export async function getItemAsync(key: string): Promise<string | null> {
  return memoryBacking.get(key) ?? null;
}

export async function setItemAsync(key: string, value: string): Promise<void> {
  memoryBacking.set(key, value);
}

export async function deleteItemAsync(key: string): Promise<void> {
  memoryBacking.delete(key);
}

export function __resetSecureStoreMock(): void {
  memoryBacking.clear();
}
