import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  parseVaultReadingPosition,
  vaultReadingPositionKey,
} from './vaultReadingPositionLogic';

const pendingWrites = new Map<string, Promise<void>>();

export async function loadVaultReadingPosition(uid: string, entryId: string): Promise<number | null> {
  const key = vaultReadingPositionKey(uid, entryId);
  return parseVaultReadingPosition(await AsyncStorage.getItem(key));
}

export async function saveVaultReadingPosition(
  uid: string,
  entryId: string,
  page: number,
): Promise<void> {
  if (!Number.isSafeInteger(page) || page < 1) return;
  const key = vaultReadingPositionKey(uid, entryId);
  const previous = pendingWrites.get(key) ?? Promise.resolve();
  const next = previous
    .catch(() => {})
    .then(() => AsyncStorage.setItem(key, String(page)));
  pendingWrites.set(key, next);
  try {
    await next;
  } finally {
    if (pendingWrites.get(key) === next) pendingWrites.delete(key);
  }
}
