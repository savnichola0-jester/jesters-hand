import {
  isSequentialPageAdvance,
  markVaultReadingPageSaved,
  nextVaultReadingStreak,
  vaultReadingEntryId,
  vaultReadingPercentage,
} from './vaultReadingProgressLogic';
import {
  clampVaultReadingPosition,
  parseVaultReadingPosition,
  vaultReadingPositionKey,
} from './vaultReadingPositionLogic';

function expectEqual<T>(actual: T, expected: T, label: string): void {
  if (actual !== expected) {
    throw new Error(`${label}: expected ${String(expected)}, got ${String(actual)}`);
  }
}

// Small, dependency-free checks for the service's deterministic ID, reader
// advancement qualification, percentage cap, and per-day streak transitions.
expectEqual(vaultReadingEntryId('book-123'), 'vault-reading-book-123', 'deterministic ID');
expectEqual(isSequentialPageAdvance(null, 1), false, 'initial page is not advancement');
expectEqual(isSequentialPageAdvance(1, 9), false, 'TOC jump is not sequential');
expectEqual(isSequentialPageAdvance(9, 10), true, 'next page is advancement');
const firstBookSession = { entryId: 'book-a', savedPage: 0 };
const secondBookSession = { entryId: 'book-b', savedPage: 0 };
expectEqual(
  markVaultReadingPageSaved(secondBookSession, firstBookSession, 'book-a', 8),
  false,
  'stale first-book completion rejected',
);
expectEqual(secondBookSession.savedPage, 0, 'stale completion cannot advance second-book cursor');
expectEqual(
  markVaultReadingPageSaved(secondBookSession, secondBookSession, 'book-b', 3),
  true,
  'current-book completion accepted',
);
expectEqual(secondBookSession.savedPage, 3, 'current-book save cursor advanced');
expectEqual(vaultReadingPercentage(4, 10), 40, 'percentage');
expectEqual(vaultReadingPercentage(12, 10), 100, 'percentage cap');
expectEqual(nextVaultReadingStreak(undefined, 0, '2025-05-01'), 1, 'first day');
expectEqual(nextVaultReadingStreak('2025-05-01', 4, '2025-05-01'), 4, 'same-day dedupe');
expectEqual(nextVaultReadingStreak('2025-05-01', 4, '2025-05-02'), 5, 'consecutive day');
expectEqual(nextVaultReadingStreak('2025-05-01', 4, '2025-05-03'), 1, 'streak reset');
expectEqual(
  vaultReadingPositionKey('member/one', 'book:one'),
  'vault-reading-position:v1:member%2Fone:book%3Aone',
  'member and book key encoding',
);
expectEqual(
  vaultReadingPositionKey('member-a', 'book-a') === vaultReadingPositionKey('member-b', 'book-a'),
  false,
  'positions are member-specific',
);
expectEqual(
  vaultReadingPositionKey('member-a', 'book-a') === vaultReadingPositionKey('member-a', 'book-b'),
  false,
  'positions are book-specific',
);
expectEqual(parseVaultReadingPosition('14'), 14, 'valid saved page');
expectEqual(parseVaultReadingPosition('0'), null, 'zero saved page rejected');
expectEqual(parseVaultReadingPosition('-2'), null, 'negative saved page rejected');
expectEqual(parseVaultReadingPosition('1.5'), null, 'fractional saved page rejected');
expectEqual(clampVaultReadingPosition(99, 20), 20, 'saved page clamps to book length');
expectEqual(clampVaultReadingPosition(null, 20), 1, 'missing saved page starts at page one');