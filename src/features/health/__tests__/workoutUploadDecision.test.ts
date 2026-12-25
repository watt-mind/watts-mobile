import { describe, expect, it } from 'vitest';

import type { SyncLedgerItem } from '../types';
import {
  decideWorkoutUpload,
  type RemoteCopy,
  type WorkoutUploadDecision,
} from '../workoutUploadDecision';

const now = Date.parse('2026-07-20T12:00:00Z');

type Row = Partial<SyncLedgerItem> & { minutesAgo?: number };
type Options = { copy?: RemoteCopy; force?: boolean; refresh?: boolean; fingerprint?: string };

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
  return decideWorkoutUpload(item, {
    copy: 'none',
    force: false,
    refresh: false,
    now,
    fingerprint: 'a',
    ...options,
  });
}

const sent = (status: SyncLedgerItem['status'], minutesAgo: number, row: Row = {}): Row => ({
  status,
  minutesAgo,
  refreshPending: true,
  sentFingerprint: 'a',
  attemptCount: status === 'pending' ? 0 : 1,
  ...row,
});
const accepted = (queuedRounds: number, minutesAgo: number, row: Row = {}) =>
  sent('pending', minutesAgo, { queuedRounds, ...row });
const own = { copy: 'own' } as const;
const refreshed = { remoteWorkoutId: 'w1' };
const asks = { canConfirm: true };
const edited = { fingerprint: 'b' };
const unreadable = { fingerprint: undefined };
/** Saved by an app version that did not remember which file it sent. */
const old = { sentFingerprint: undefined };

describe('decideWorkoutUpload', () => {
  it.each<[string, Row | null, Options, WorkoutUploadDecision]>([
    // New
    ['no row', null, {}, 'upload'],
    ['no row, on the server', null, own, 'settle'],
    ['no row, refresh', null, { ...own, force: true, refresh: true }, 'upload'],
    ['no row, from another source', null, { copy: 'other', force: true, refresh: true }, 'settle'],
    ['seeded', {}, {}, 'upload'],

    // Outstanding: sent, no answer
    ['first failure', sent('failed', 0), {}, 'upload'],
    ['first failure, arrived', sent('failed', 0), own, 'upload'],
    ['second failure, arrived', sent('failed', 5, { attemptCount: 2 }), own, 'wait'],
    ['out of attempts', sent('failed', 99, { attemptCount: 5 }), {}, 'failed'],
    ['out of attempts, forced', sent('failed', 0, { attemptCount: 5 }), { force: true }, 'upload'],
    ['out of attempts, arrived', sent('failed', 31, { attemptCount: 5 }), own, 'settle'],
    [
      'refresh out of attempts',
      sent('failed', 31, { attemptCount: 5, ...refreshed }),
      own,
      'giveUp',
    ],
    ['app killed', sent('syncing', 10), {}, 'wait'],
    ['app killed long ago', sent('syncing', 31), {}, 'upload'],
    ['app killed, clock set back', sent('syncing', -60), {}, 'upload'],
    ['app killed every time', sent('syncing', 31, { attemptCount: 5 }), {}, 'failed'],

    // Accepted
    ['queued', accepted(1, 29), {}, 'wait'],
    ['queued, forced', accepted(1, 1), { force: true }, 'confirm'],
    ['queued, arrived', accepted(1, 4), own, 'wait'],
    ['queued, arrived a while ago', accepted(1, 6), own, 'confirm'],
    ['queued, another source has it', accepted(1, 1), { copy: 'other' }, 'settle'],
    ['failed to confirm', sent('failed', 10, { queuedRounds: 1, attemptCount: 1 }), {}, 'wait'],
    ['failed to confirm, later', sent('failed', 31, { queuedRounds: 1 }), {}, 'confirm'],
    ['never confirmed', sent('failed', 31, { queuedRounds: 1, attemptCount: 5 }), {}, 'giveUp'],
    ['last upload', accepted(4, 29), {}, 'wait'],
    ['last question', accepted(4, 31), {}, 'confirm'],
    ['last question, arrived', accepted(4, 31), own, 'confirm'],
    ['no result', accepted(5, 0), {}, 'giveUp'],
    ['no result, arrived', accepted(5, 0), own, 'settle'],
    ['no result, one of two files arrived', accepted(5, 0, { hasOlderFile: true }), own, 'giveUp'],
    ['no result for a refresh', accepted(5, 0, refreshed), own, 'giveUp'],

    // Accepted by a server that answers without queueing
    ['asked twice', accepted(2, 59, asks), {}, 'wait'],
    ['asked twice, later', accepted(2, 61, asks), {}, 'confirm'],
    ['import takes hours', accepted(3, 121, asks), {}, 'upload'],
    ['uploaded again', accepted(4, 241, asks), {}, 'confirm'],
    ['last wait', accepted(6, 959, asks), own, 'wait'],
    ['last question after a day', accepted(6, 961, asks), own, 'confirm'],
    ['still queued after a day', accepted(7, 0, asks), own, 'giveUp'],

    // The data changed after the upload
    ['edited while queued', accepted(1, 29), edited, 'wait'],
    ['edited while queued, later', accepted(1, 31), edited, 'upload'],
    ['edited during a long wait', accepted(6, 31, asks), edited, 'upload'],
    ['edited while queued, forced', accepted(1, 1), { ...edited, force: true }, 'upload'],
    ['edited while queued, arrived', accepted(5, 31), { ...edited, ...own }, 'upload'],
    ['edited after the last attempt', sent('failed', 31, { attemptCount: 5 }), edited, 'upload'],
    ['edited after a sync', { status: 'synced', ...refreshed }, edited, 'done'],
    ['edited after giving up', sent('failed', 31, { abandoned: true }), edited, 'upload'],

    // The phone can't read the workout
    ['unreadable', accepted(1, 29), unreadable, 'wait'],
    ['unreadable, later', accepted(1, 31), unreadable, 'confirm'],
    ['unreadable to the end', accepted(5, 0), unreadable, 'giveUp'],

    // Saved by an older app version
    ['old, pending', { status: 'pending', attemptCount: 2, minutesAgo: 29 }, {}, 'wait'],
    ['old, pending, later', { status: 'pending', attemptCount: 2, minutesAgo: 31 }, {}, 'upload'],
    ['old, pending, forced', { status: 'pending', attemptCount: 2 }, { force: true }, 'upload'],
    ['old, queued', accepted(2, 31, old), own, 'upload'],
    ['old, queued refresh', accepted(6, 31, { ...old, ...asks, ...refreshed }), own, 'upload'],
    ['old, queued refresh, unreadable', accepted(5, 0, old), unreadable, 'giveUp'],
    ['old, failed', { status: 'failed', attemptCount: 5, minutesAgo: 31 }, {}, 'failed'],
    ['old, failed, arrived', { status: 'failed', attemptCount: 5, minutesAgo: 31 }, own, 'settle'],
    ['old, synced', { status: 'synced', ...refreshed }, own, 'done'],
    ['old, given up', { status: 'failed', abandoned: true, minutesAgo: 31 }, {}, 'abandoned'],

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
