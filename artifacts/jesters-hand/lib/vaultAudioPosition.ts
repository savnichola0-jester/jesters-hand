import AsyncStorage from '@react-native-async-storage/async-storage';

const PREFIX = 'vault-audio-position:v1:';
const pendingWrites = new Map<string, Promise<void>>();

export function vaultAudioPositionKey(uid: string, entryId: string, trackId: string): string {
  return `${PREFIX}${encodeURIComponent(uid)}:${encodeURIComponent(entryId)}:${encodeURIComponent(trackId)}`;
}

export async function loadVaultAudioPosition(
  uid: string,
  entryId: string,
  trackId: string,
): Promise<number> {
  const raw = await AsyncStorage.getItem(vaultAudioPositionKey(uid, entryId, trackId));
  const value = raw === null ? 0 : Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : 0;
}

export async function saveVaultAudioPosition(
  uid: string,
  entryId: string,
  trackId: string,
  seconds: number,
): Promise<void> {
  if (!Number.isFinite(seconds) || seconds < 0) return;
  const key = vaultAudioPositionKey(uid, entryId, trackId);
  const previous = pendingWrites.get(key) ?? Promise.resolve();
  const next = previous.catch(() => {}).then(() => AsyncStorage.setItem(key, String(seconds)));
  pendingWrites.set(key, next);
  try {
    await next;
  } finally {
    if (pendingWrites.get(key) === next) pendingWrites.delete(key);
  }
}
