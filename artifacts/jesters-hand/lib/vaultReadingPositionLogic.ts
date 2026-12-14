const READING_POSITION_PREFIX = 'vault-reading-position:v1:';

export function vaultReadingPositionKey(uid: string, entryId: string): string {
  return `${READING_POSITION_PREFIX}${encodeURIComponent(uid)}:${encodeURIComponent(entryId)}`;
}

export function parseVaultReadingPosition(value: string | null): number | null {
  if (value === null || value.trim() === '') return null;
  const page = Number(value);
  return Number.isSafeInteger(page) && page >= 1 ? page : null;
}

export function clampVaultReadingPosition(page: number | null, pageCount: number): number {
  if (!Number.isSafeInteger(pageCount) || pageCount < 1) return 1;
  if (!Number.isSafeInteger(page) || page === null || page < 1) return 1;
  return Math.min(page, pageCount);
}
