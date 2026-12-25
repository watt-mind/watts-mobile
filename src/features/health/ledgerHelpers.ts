import type { SyncLedgerItem, SyncLedgerKind, SyncLedgerStatus } from './types';
import { LOOKBACK_DAYS, WELLNESS_LEDGER_MAX, WORKOUT_LEDGER_MAX } from './types';
import { lookbackStartDate } from './mapToWellnessPayload';
import { t } from '@/src/i18n';

export function wellnessLedgerId(date: string): string {
  return `wellness:${date}`;
}

export function workoutLedgerId(platformSessionId: string): string {
  return `workout:${platformSessionId}`;
}

export function sortLedgerNewestFirst(items: SyncLedgerItem[]): SyncLedgerItem[] {
  return [...items].sort((a, b) => {
    const aTime = a.lastAttemptAt ?? a.lastSuccessAt ?? a.startedAt ?? a.localDate ?? '';
    const bTime = b.lastAttemptAt ?? b.lastSuccessAt ?? b.startedAt ?? b.localDate ?? '';
    return bTime.localeCompare(aTime);
  });
}

export function filterLedgerByAttention(
  items: SyncLedgerItem[],
  filter: 'all' | 'failed' | 'needs_sync',
): SyncLedgerItem[] {
  if (filter === 'failed') return items.filter((i) => i.status === 'failed');
  if (filter === 'needs_sync') return items.filter((i) => i.status === 'needs_sync');
  return items;
}

/**
 * Cap retention: newest wellness dates and newest workouts kept. Workouts that a pass can
 * still read are kept beyond the cap. Without their row they would count as new again.
 */
export function applyLedgerRetention(items: SyncLedgerItem[]): SyncLedgerItem[] {
  const wellness = sortLedgerNewestFirst(items.filter((i) => i.kind === 'wellness')).slice(
    0,
    WELLNESS_LEDGER_MAX,
  );
  const readableFrom = lookbackStartDate(LOOKBACK_DAYS + 1).getTime();
  const workouts = sortLedgerNewestFirst(items.filter((i) => i.kind === 'workout')).filter(
    (item, index) =>
      index < WORKOUT_LEDGER_MAX || new Date(item.startedAt ?? NaN).getTime() >= readableFrom,
  );
  return sortLedgerNewestFirst([...wellness, ...workouts]);
}

export function upsertLedgerItem(items: SyncLedgerItem[], patch: SyncLedgerItem): SyncLedgerItem[] {
  const idx = items.findIndex((i) => i.id === patch.id);
  if (idx === -1) return applyLedgerRetention([patch, ...items]);
  const next = [...items];
  next[idx] = patch;
  return applyLedgerRetention(next);
}

export function beginLedgerAttempt(
  item: SyncLedgerItem,
  at: string = new Date().toISOString(),
): SyncLedgerItem {
  return {
    ...item,
    status: 'syncing',
    lastAttemptAt: at,
    attemptCount: item.attemptCount + 1,
    lastError: undefined,
    abandoned: undefined,
  };
}

/**
 * `attemptCount` is reset here so the orchestrator's backoff counts *consecutive*
 * failures, not lifetime attempts (CW-478). Today's wellness sample re-uploads on
 * every pass (always inside the resync window), so a lifetime counter passes
 * MAX_AUTO_SYNC_ATTEMPTS within hours of healthy syncing — after which the first
 * transient failure would wedge the item permanently: auto-retry refuses it, and
 * the unresolved failure pins the watermark so every pass re-reads the full
 * lookback until someone taps Retry by hand.
 */
export function completeLedgerSuccess(
  item: SyncLedgerItem,
  opts: {
    remoteWorkoutId?: string;
    contentFingerprint?: string;
    serverDuplicateNoId?: boolean;
    at?: string;
  } = {},
): SyncLedgerItem {
  const at = opts.at ?? new Date().toISOString();
  return {
    ...item,
    status: 'synced',
    lastSuccessAt: at,
    lastAttemptAt: at,
    attemptCount: 0,
    lastError: undefined,
    abandoned: undefined,
    refreshPending: undefined,
    sentFingerprint: undefined,
    hasOlderFile: undefined,
    queuedRounds: undefined,
    canConfirm: undefined,
    failedFingerprint: undefined,
    remoteWorkoutId: opts.remoteWorkoutId ?? item.remoteWorkoutId,
    serverDuplicateNoId: opts.serverDuplicateNoId ?? item.serverDuplicateNoId,
    contentFingerprint: opts.contentFingerprint ?? item.contentFingerprint,
  };
}

/**
 * A workout item is converged when the server demonstrably holds it: either we
 * recorded its remote id, or the server told us it was a duplicate without one
 * (CW-463). Converged items are not re-uploaded by later passes.
 */
export function isWorkoutLedgerConverged(item: SyncLedgerItem | undefined): boolean {
  if (!item || item.status !== 'synced') return false;
  return !!item.remoteWorkoutId || item.serverDuplicateNoId === true;
}

/**
 * A file of this workout was sent, but the server has not said that it is stored. Rows of
 * older app versions are only marked as pending.
 */
export function isUploadUnconfirmed(item: SyncLedgerItem | undefined): boolean {
  return item?.refreshPending === true || item?.status === 'pending';
}

/**
 * Whether this phone's copy on the server shows that the upload arrived. It does not when the
 * server had an older copy before (`remoteWorkoutId`), or was sent another file as well.
 */
export function isProvenByCopy(item: SyncLedgerItem): boolean {
  return !isUploadUnconfirmed(item) || (!item.remoteWorkoutId && !item.hasOlderFile);
}

/** Rows of older app versions have no count of their own. */
export function queuedRoundsOf(item: SyncLedgerItem | undefined): number {
  return item?.queuedRounds ?? (item?.status === 'pending' ? item.attemptCount : 0);
}

/**
 * Mark an item failed. An item that is already `synced` is never downgraded —
 * its data is on the server, and flipping it to `failed` (e.g. from an
 * unrelated pass-level error) would show a bogus "Failed" row with a Retry
 * button for work that actually succeeded (CW-461). A genuine re-upload
 * attempt always goes through beginLedgerAttempt first, so it is `syncing`
 * by the time it can fail here.
 */
export function completeLedgerFailure(
  item: SyncLedgerItem,
  error: string,
  at: string = new Date().toISOString(),
): SyncLedgerItem {
  if (item.status === 'synced') return item;
  return {
    ...item,
    status: 'failed',
    lastAttemptAt: at,
    lastError: error.slice(0, 160),
  };
}

/** The server has the file, so earlier failures no longer count towards the limit. */
export function completeLedgerPending(
  item: SyncLedgerItem,
  at: string = new Date().toISOString(),
): SyncLedgerItem {
  return {
    ...item,
    status: 'pending',
    lastAttemptAt: at,
    attemptCount: 0,
    queuedRounds: queuedRoundsOf(item) + 1,
    lastError: undefined,
  };
}

export function seedNeedsSync(
  kind: SyncLedgerKind,
  base: Omit<SyncLedgerItem, 'status' | 'attemptCount'>,
): SyncLedgerItem {
  return {
    ...base,
    kind,
    status: 'needs_sync',
    attemptCount: 0,
  };
}

export function isAttentionStatus(status: SyncLedgerStatus): boolean {
  return status === 'failed' || status === 'needs_sync';
}

export function formatLedgerStatusLabel(status: SyncLedgerStatus): string {
  switch (status) {
    case 'pending':
      return t('Pending');
    case 'syncing':
      return t('Syncing');
    case 'synced':
      return t('Synced');
    case 'failed':
      return t('Failed');
    case 'needs_sync':
      return t('Needs sync');
    default:
      return status;
  }
}
