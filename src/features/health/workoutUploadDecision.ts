import { isUploadUnconfirmed, isWorkoutLedgerConverged, queuedRoundsOf } from './ledgerHelpers';
import type { SyncLedgerItem } from './types';

/** Stop on its own after this many attempts in a row without an answer (manual retry still works). */
export const MAX_AUTO_SYNC_ATTEMPTS = 5;
/** Time for the server to process a file before it is asked about it again. */
const QUEUED_RETRY_AFTER_MS = 30 * 60 * 1000;
/** The first upload is usually processed by the time its workout is on the server. */
const FIRST_CONFIRM_AFTER_MS = 5 * 60 * 1000;
/** Without `canConfirm` every question is an upload that the server queues once more. */
const MAX_UPLOAD_ROUNDS = 4;
/** Asking costs nothing with `canConfirm`, and the wait doubles each time: more than a day. */
const MAX_CONFIRM_ROUNDS = 6;
/** By then the server may have lost the import, so the file is uploaded again instead. */
const REQUEUE_AT_ROUND = 3;

/** What the server's list has for a workout: this phone's copy, or one from another source. */
export type RemoteCopy = 'none' | 'own' | 'other';

export type WorkoutUploadDecision =
  /** Confirmed earlier. */
  | 'done'
  /** Mark as synced: the server has it, and there is nothing left to learn. */
  | 'settle'
  /** Send the file. */
  | 'upload'
  /** Ask whether the file sent before is processed. */
  | 'confirm'
  /** The server gets more time. */
  | 'wait'
  /** Never arrived, out of attempts. Later passes keep reading it. */
  | 'failed'
  /** Arrived, but never confirmed. Record that and stop. */
  | 'giveUp'
  /** Given up on before. */
  | 'abandoned';

function waitMs(item: SyncLedgerItem, copy: RemoteCopy): number {
  const rounds = queuedRoundsOf(item);
  switch (item.status) {
    case 'pending':
    // An attempt that the app did not live to finish. Its file may have arrived.
    case 'syncing':
      if (copy === 'own' && rounds <= 1) return FIRST_CONFIRM_AFTER_MS;
      return QUEUED_RETRY_AFTER_MS * (item.canConfirm ? 2 ** Math.max(0, rounds - 1) : 1);
    case 'failed':
      return rounds > 0 || (copy === 'own' && item.attemptCount > 1) ? QUEUED_RETRY_AFTER_MS : 0;
    default:
      return 0;
  }
}

function isWaiting(item: SyncLedgerItem, copy: RemoteCopy, now: number): boolean {
  const elapsed = now - Date.parse(item.lastAttemptAt ?? '');
  return elapsed >= 0 && elapsed < waitMs(item, copy);
}

/**
 * The next step for one workout. An upload moves its ledger row through these states:
 *
 * | State       | Row                               | Left by                                   |
 * | ----------- | --------------------------------- | ----------------------------------------- |
 * | new         | none, or not `refreshPending`     | upload, or a copy on the server           |
 * | outstanding | `syncing` or `failed`, no rounds  | an answer; `failed` after 5 attempts      |
 * | accepted    | `queuedRounds` > 0                | confirmation; given up after the last one |
 * | confirmed   | `synced`                          | a refresh the athlete asks for            |
 * | given up    | `failed` and `abandoned`          | a sync the athlete asks for               |
 *
 * `remoteWorkoutId` on an unconfirmed row means that the server had an older copy before. So
 * the workout being there proves that a first upload arrived, but nothing about a refresh.
 */
export function decideWorkoutUpload(
  item: SyncLedgerItem | undefined,
  {
    copy,
    force,
    refresh,
    now,
  }: { copy: RemoteCopy; force: boolean; refresh: boolean; now: number },
): WorkoutUploadDecision {
  if (!force && isWorkoutLedgerConverged(item)) return 'done';
  const isUnconfirmed = isUploadUnconfirmed(item);
  // Only the copy uploaded from this phone can be refreshed.
  if (copy === 'other' || (copy === 'own' && !refresh && !isUnconfirmed)) return 'settle';
  if (!item) return 'upload';
  if (force) return refresh || item.abandoned || !isUnconfirmed ? 'upload' : 'confirm';

  if (!item.abandoned && isWaiting(item, copy, now)) return 'wait';

  const rounds = queuedRoundsOf(item);
  const isOutOfRounds = rounds >= (item.canConfirm ? MAX_CONFIRM_ROUNDS : MAX_UPLOAD_ROUNDS);
  if (item.abandoned || isOutOfRounds || item.attemptCount >= MAX_AUTO_SYNC_ATTEMPTS) {
    // A server that still calls the file queued knows better than its list of workouts.
    const isKnownUnfinished = item.canConfirm && isOutOfRounds;
    if (copy === 'own' && !item.remoteWorkoutId && !isKnownUnfinished) return 'settle';
    if (item.abandoned) return 'abandoned';
    return rounds > 0 || copy === 'own' ? 'giveUp' : 'failed';
  }

  if (!isUnconfirmed || (item.canConfirm && rounds === REQUEUE_AT_ROUND)) return 'upload';
  return 'confirm';
}
