import { describe, expect, it } from 'vitest';

import type { SyncLedgerItem } from '../types';
import {
  decideWorkoutUpload,
  type RemoteCopy,
  type WorkoutUploadDecision,
} from '../workoutUploadDecision';

const now = Date.parse('2026-07-20T12:00:00Z');

type Row = Partial<SyncLedgerItem> & { minutesAgo?: number };
type Options = { copy?: RemoteCopy; force?: boolean; refresh?: boolean };

function decide(row: Row | null, options: Options = {}) {
  const { minutesAgo = 0, ...fields } = row ?? {};
  const item: SyncLedgerItem | undefined = row
    ? {
        id: 'workout:1',
        kind: 'workout',
        platform: 'healthkit',
        title: 'Ride',
        status: 'needs_sync',
        attemptCount: 0,
        lastAttemptAt: new Date(now - minutesAgo * 60_000).toISOString(),
        ...fields,
      }
    : undefined;
  return decideWorkoutUpload(item, { copy: 'none', force: false, refresh: false, now, ...options });
}

const sent = (status: SyncLedgerItem['status'], minutesAgo: number, row: Row = {}): Row => ({
  status,
  minutesAgo,
  refreshPending: true,
  attemptCount: status === 'pending' ? 0 : 1,
  ...row,
});
const accepted = (queuedRounds: number, minutesAgo: number, row: Row = {}) =>
  sent('pending', minutesAgo, { queuedRounds, ...row });
const own = { copy: 'own' } as const;
const refreshed = { remoteWorkoutId: 'w1' };
const asks = { canConfirm: true };

describe('decideWorkoutUpload', () => {
  it.each<[string, Row | null, Options, WorkoutUploadDecision]>([
    // New
    ['no row', null, {}, 'upload'],
    ['no row, on the server', null, own, 'settle'],
    ['no row, refresh', null, { ...own, force: true, refresh: true }, 'upload'],
    ['no row, from another source', null, { copy: 'other', force: true, refresh: true }, 'settle'],
    ['seeded', {}, {}, 'upload'],

    // Outstanding: sent, no answer
    ['first failure', sent('failed', 0), {}, 'confirm'],
    ['first failure, arrived', sent('failed', 0), own, 'confirm'],
    ['second failure, arrived', sent('failed', 5, { attemptCount: 2 }), own, 'wait'],
    ['out of attempts', sent('failed', 99, { attemptCount: 5 }), {}, 'failed'],
    ['out of attempts, forced', sent('failed', 0, { attemptCount: 5 }), { force: true }, 'confirm'],
    ['out of attempts, arrived', sent('failed', 31, { attemptCount: 5 }), own, 'settle'],
    [
      'refresh out of attempts',
      sent('failed', 31, { attemptCount: 5, ...refreshed }),
      own,
      'giveUp',
    ],
    ['app killed', sent('syncing', 10), {}, 'wait'],
    ['app killed long ago', sent('syncing', 31), {}, 'confirm'],
    ['app killed, clock set back', sent('syncing', -60), {}, 'confirm'],
    ['app killed every time', sent('syncing', 31, { attemptCount: 5 }), {}, 'failed'],

    // Accepted
    ['queued', accepted(1, 29), {}, 'wait'],
    ['queued, forced', accepted(1, 1), { force: true }, 'confirm'],
    ['queued, arrived', accepted(1, 4), own, 'wait'],
    ['queued, arrived a while ago', accepted(1, 6), own, 'confirm'],
    ['queued, another source has it', accepted(1, 1), { copy: 'other' }, 'settle'],
    [
      'queued by an older app version',
      { status: 'pending', attemptCount: 2, minutesAgo: 31 },
      {},
      'confirm',
    ],
    ['failed to confirm', sent('failed', 10, { queuedRounds: 1, attemptCount: 1 }), {}, 'wait'],
    ['failed to confirm, later', sent('failed', 31, { queuedRounds: 1 }), {}, 'confirm'],
    ['never confirmed', sent('failed', 31, { queuedRounds: 1, attemptCount: 5 }), {}, 'giveUp'],
    ['last upload', accepted(4, 29), {}, 'wait'],
    ['last upload, no result', accepted(4, 31), {}, 'giveUp'],
    ['last upload, arrived', accepted(4, 31), own, 'settle'],
    ['last refresh', accepted(4, 31, refreshed), own, 'giveUp'],

    // Accepted by a server that answers without queueing
    ['asked twice', accepted(2, 59, asks), {}, 'wait'],
    ['asked twice, later', accepted(2, 61, asks), {}, 'confirm'],
    ['import takes hours', accepted(3, 121, asks), {}, 'upload'],
    ['uploaded again', accepted(4, 241, asks), {}, 'confirm'],
    ['still queued after a day', accepted(6, 961, asks), own, 'giveUp'],

    // Confirmed
    ['synced', { status: 'synced', ...refreshed }, {}, 'done'],
    ['synced, forced', { status: 'synced', ...refreshed }, { ...own, force: true }, 'settle'],
    [
      'synced, refresh',
      { status: 'synced', ...refreshed },
      { ...own, force: true, refresh: true },
      'upload',
    ],

    // Given up
    ['given up', sent('failed', 0, { abandoned: true }), {}, 'abandoned'],
    ['given up, arrived later', sent('failed', 0, { abandoned: true }), own, 'settle'],
    ['given up refresh', sent('failed', 0, { abandoned: true, ...refreshed }), own, 'abandoned'],
    ['given up, forced', sent('failed', 0, { abandoned: true }), { force: true }, 'upload'],
  ])('%s', (_, row, options, expected) => {
    expect(decide(row, options)).toBe(expected);
  });
});
