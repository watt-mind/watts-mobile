import { onlineManager } from '@tanstack/react-query';
import { Platform } from 'react-native';

import { loadTokens } from '@/src/auth/tokenStorage';
import { isCurrentAccountGranted } from '@/src/features/ai-consent/aiConsent';
import { t } from '@/src/i18n';
import { localDateYmd } from '@/src/lib/date';
import { createKeyedSingleFlight } from '@/src/lib/keyedSingleFlight';

import { workoutFitFingerprint } from './buildMinimalFit';
import { fetchRemoteWorkoutsForMatch } from './fetchRemoteWorkouts';
import { getLedgerItem, loadSyncLedger, saveLedgerItem } from './ledger';
import {
  beginLedgerAttempt,
  completeLedgerFailure,
  completeLedgerPending,
  completeLedgerSuccess,
  isProvenByCopy,
  isUploadUnconfirmed,
  isWorkoutLedgerConverged,
  queuedRoundsOf,
  seedNeedsSync,
  wellnessLedgerId,
  workoutLedgerId,
} from './ledgerHelpers';
import {
  mapSampleToWellnessPayload,
  sampleHasMetrics,
  wellnessContentFingerprint,
  wellnessHistoryTitle,
} from './mapToWellnessPayload';
import { isOwnRemoteCopy, matchRemoteWorkout, workoutHistoryTitle } from './matchRemoteWorkout';
import { readPlatformWellness, readPlatformWorkouts } from './readers';
import { isUnsyncedRecentStatus } from './recentWorkoutRows';
import { findPlatformWorkoutSession, listRecentPlatformWorkoutsWithStatus } from './recentWorkouts';
import { loadHealthSyncPreferences, markHealthSyncSuccess } from './syncPreferences';
import type {
  DailyWellnessSample,
  HealthPlatform,
  PlatformWorkoutSession,
  SyncLedgerItem,
  SyncLedgerKind,
} from './types';
import { LOOKBACK_DAYS } from './types';
import { uploadWellnessPayload } from './uploadWellness';
import { uploadPlatformWorkout } from './uploadWorkout';
import {
  clearWatermarks,
  getRewindCount,
  markWideRead,
  resolveReadWindow,
  rewindWatermark,
  setWatermark,
} from './watermarks';
import { decideWorkoutUpload, MAX_AUTO_SYNC_ATTEMPTS } from './workoutUploadDecision';

type PassRequest = { force: boolean; fullResync: boolean };
type SyncPass = { request: PassRequest; generation: number; promise: Promise<SyncPassResult> };

let inFlight: SyncPass | null = null;
/** One pass waiting for `inFlight` to end, because that one does less than was asked for. */
let followUp: SyncPass | null = null;

/**
 * Manual sync entry points (retryLedgerItem, syncWorkoutByPlatformSessionId,
 * syncUnsyncedWorkouts) run outside the single-flight `inFlight` pass and can be
 * triggered concurrently with each other and with a background pass. Each one's
 * promise is tracked here so clearHealthSyncOnSignOut can await all of them —
 * not just `inFlight` — before clearing local state.
 */
const manualSyncInFlight = new Set<Promise<unknown>>();

function trackManualSync<T>(op: Promise<T>): Promise<T> {
  const tracked = op.finally(() => {
    manualSyncInFlight.delete(tracked);
  });
  manualSyncInFlight.add(tracked);
  return tracked;
}

/**
 * Per-ledger-item lock (CW-343).
 *
 * `inFlight` above only single-flights a whole pass, and the manual entry points
 * deliberately run outside it. Syncing one item is a read-modify-write over its
 * ledger row — getLedgerItem → decide → beginLedgerAttempt → saveLedgerItem →
 * upload — so two overlapping callers targeting the same id both read the same
 * stale snapshot, both clear the converged/pending/backoff guards, and both
 * upload. Live trigger: tapping Retry exactly as the foreground poll or the
 * hourly background task picks up the same session.
 *
 * The gate has to be keyed on the ledger id, not global: keying it globally
 * would queue an unrelated retry behind a full pass. Every read-modify-write on
 * a single item now runs inside this lock, so a second caller for the same id
 * joins the running attempt (and gets its result) instead of issuing its own
 * upload, while different ids keep running in parallel.
 */
const ledgerItemLock = createKeyedSingleFlight();

/**
 * Monotonic generation bumped when sign-out begins (see clearHealthSyncOnSignOut).
 * A running `runHealthSyncPass` captures this value at start; if it goes stale
 * mid-pass, the pass refuses to persist any further ledger/watermark write —
 * closing the window where a sync started before sign-out could still write
 * (or upload with a token that's about to be invalidated) after the clear runs.
 */
let healthSyncGeneration = 0;

export function bumpHealthSyncGeneration(): number {
  healthSyncGeneration += 1;
  return healthSyncGeneration;
}

export function getHealthSyncGeneration(): number {
  return healthSyncGeneration;
}

function isHealthSyncGenerationCurrent(generation: number): boolean {
  return generation === healthSyncGeneration;
}

/**
 * Await any pass already in flight so its writes are guaranteed to either finish
 * or bail out (via the generation check) before the caller proceeds. Used by
 * clearHealthSyncOnSignOut so the ledger clear cannot race a stale pass.
 */
export async function awaitInFlightHealthSyncPass(): Promise<void> {
  const pending: Promise<unknown>[] = [...manualSyncInFlight];
  if (inFlight) pending.push(inFlight.promise);
  if (followUp) pending.push(followUp.promise);
  if (pending.length === 0) return;
  await Promise.all(
    pending.map((p) =>
      p.catch(() => {
        // Any failure is the operation's own concern — nothing to surface here.
      }),
    ),
  );
}

export type SyncPassResult = {
  wellnessAttempted: number;
  wellnessSynced: number;
  wellnessFailed: number;
  workoutsAttempted: number;
  workoutsSynced: number;
  workoutsFailed: number;
  workoutsPending: number;
  /** Workouts given up on after repeated unresolved queued rounds (CW-463). */
  workoutsAbandoned: number;
  wellnessPassError: boolean;
  workoutPassError: boolean;
  /** False when the platform store returned no usable data at all (e.g. iOS silently denied reads). */
  foundLocalData: boolean;
  skipped: boolean;
  reason?: string;
  /** True when a sign-out happened mid-pass and the pass stopped writing early. */
  signedOutMidPass: boolean;
};

/** Changed data gets new automatic attempts this long after the last failed one. */
const FAILED_RETRY_AFTER_MS = 30 * 60 * 1000;

function emptyResult(partial: Partial<SyncPassResult> & { skipped: boolean }): SyncPassResult {
  return {
    wellnessAttempted: 0,
    wellnessSynced: 0,
    wellnessFailed: 0,
    workoutsAttempted: 0,
    workoutsSynced: 0,
    workoutsFailed: 0,
    workoutsPending: 0,
    workoutsAbandoned: 0,
    wellnessPassError: false,
    workoutPassError: false,
    foundLocalData: false,
    signedOutMidPass: false,
    ...partial,
  };
}

async function ensureAuthenticated(): Promise<boolean> {
  const tokens = await loadTokens();
  return !!tokens?.accessToken;
}

/** Rows of older app versions have no fingerprint. From this day on, their data may have changed. */
function yesterdayYmd(): string {
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  return localDateYmd(yesterday);
}

function currentPlatform(): HealthPlatform | null {
  if (Platform.OS === 'ios') return 'healthkit';
  if (Platform.OS === 'android') return 'health_connect';
  return null;
}

type WellnessSyncStatus = 'synced' | 'failed' | 'skipped' | 'cancelled';

/**
 * Sync one wellness day. Serialised per ledger id — an overlapping caller for
 * the same day joins this attempt rather than starting a second upload.
 */
async function syncWellnessSample(
  sample: DailyWellnessSample,
  force = false,
  generation?: number,
): Promise<WellnessSyncStatus> {
  if (!sampleHasMetrics(sample)) return 'skipped';
  if (generation !== undefined && !isHealthSyncGenerationCurrent(generation)) return 'cancelled';

  const id = wellnessLedgerId(sample.date);
  return ledgerItemLock(id, () => syncWellnessSampleLocked(id, sample, force, generation));
}

async function syncWellnessSampleLocked(
  id: string,
  sample: DailyWellnessSample,
  force: boolean,
  generation: number | undefined,
): Promise<WellnessSyncStatus> {
  const existing = await getLedgerItem(id);
  const fingerprint = wellnessContentFingerprint(sample);

  if (!force && existing?.status === 'synced') {
    const isUnchanged = existing.contentFingerprint
      ? existing.contentFingerprint === fingerprint
      : sample.date < yesterdayYmd();
    if (isUnchanged) return 'skipped';
  }

  // Back off items that keep failing; a manual retry (force) resumes them.
  let previous = existing;
  if (!force && existing?.status === 'failed' && existing.attemptCount >= MAX_AUTO_SYNC_ATTEMPTS) {
    const failedAt = new Date(existing.lastAttemptAt ?? 0).getTime();
    if (
      existing.failedFingerprint === fingerprint ||
      Math.abs(Date.now() - failedAt) < FAILED_RETRY_AFTER_MS
    ) {
      // Keep the pass unresolved so its watermark cannot move beyond an item
      // that still needs a retry.
      return 'failed';
    }
    previous = { ...existing, attemptCount: 0 };
  }
  let item: SyncLedgerItem =
    previous ??
    seedNeedsSync('wellness', {
      id,
      kind: 'wellness',
      platform: sample.platform,
      title: wellnessHistoryTitle(sample.date),
      localDate: sample.date,
    });

  item = beginLedgerAttempt(item);
  if (generation !== undefined && !isHealthSyncGenerationCurrent(generation)) return 'cancelled';
  await saveLedgerItem(item);

  try {
    await uploadWellnessPayload(mapSampleToWellnessPayload(sample));
    if (generation !== undefined && !isHealthSyncGenerationCurrent(generation)) return 'cancelled';
    item = completeLedgerSuccess(item, { contentFingerprint: fingerprint });
    await saveLedgerItem(item);
    await markHealthSyncSuccess(item.lastSuccessAt);
    return 'synced';
  } catch (err) {
    if (generation !== undefined && !isHealthSyncGenerationCurrent(generation)) return 'cancelled';
    const message = err instanceof Error ? err.message : t('Upload failed');
    item = { ...completeLedgerFailure(item, message), failedFingerprint: fingerprint };
    await saveLedgerItem(item);
    return 'failed';
  }
}

type RemoteWorkouts = Awaited<ReturnType<typeof fetchRemoteWorkoutsForMatch>>;

type WorkoutSyncStatus = 'synced' | 'pending' | 'abandoned' | 'failed' | 'skipped' | 'cancelled';

/**
 * Sync one platform workout. Serialised per ledger id — an overlapping caller
 * for the same session joins this attempt rather than issuing a second upload
 * (CW-343); different sessions are unaffected and still run in parallel.
 */
async function syncWorkoutSession(
  session: PlatformWorkoutSession,
  remotes: RemoteWorkouts,
  force = false,
  generation?: number,
  refreshExisting = false,
): Promise<WorkoutSyncStatus> {
  if (generation !== undefined && !isHealthSyncGenerationCurrent(generation)) return 'cancelled';

  const id = workoutLedgerId(session.platformSessionId);
  return ledgerItemLock(id, () =>
    syncWorkoutSessionLocked(id, session, remotes, force, generation, refreshExisting),
  );
}

async function syncWorkoutSessionLocked(
  id: string,
  session: PlatformWorkoutSession,
  remotes: RemoteWorkouts,
  force: boolean,
  generation: number | undefined,
  refreshExisting: boolean,
): Promise<WorkoutSyncStatus> {
  const existing = await getLedgerItem(id);

  if (generation !== undefined && !isHealthSyncGenerationCurrent(generation)) return 'cancelled';

  const matched = matchRemoteWorkout(session, remotes);
  const isOwnCopy = matched != null && isOwnRemoteCopy(session, matched);
  const fingerprint = workoutFitFingerprint(session);
  const decision = decideWorkoutUpload(existing, {
    copy: isOwnCopy ? 'own' : matched ? 'other' : 'none',
    force,
    refresh: refreshExisting,
    now: Date.now(),
    fingerprint,
  });
  if (decision === 'done') return 'skipped';
  if (decision === 'wait') return 'pending';
  if (decision === 'abandoned') return 'abandoned';

  let item: SyncLedgerItem =
    existing ??
    seedNeedsSync('workout', {
      id,
      kind: 'workout',
      platform: session.platform,
      title: workoutHistoryTitle(session),
      startedAt: session.startedAt,
    });

  if (decision === 'settle') {
    item = completeLedgerSuccess(item, { remoteWorkoutId: matched?.id });
    await saveLedgerItem(item);
    await markHealthSyncSuccess(item.lastSuccessAt);
    return 'synced';
  }
  if (decision === 'failed') {
    // Block watermark advancement without issuing an unbounded number of uploads.
    if (item.status !== 'failed') {
      await saveLedgerItem(completeLedgerFailure(item, t('Upload failed')));
    }
    return 'failed';
  }
  if (decision === 'giveUp') {
    // It must not pin the watermark forever: record why, and let the pass move on (CW-463).
    const attemptCount = queuedRoundsOf(item) || item.attemptCount;
    const message = isOwnCopy
      ? t(
          'Server accepted the workout but did not process it ({attemptCount} attempts). Tap Retry to try again.',
          { attemptCount },
        )
      : t(
          'Server accepted the workout but never returned an id ({attemptCount} attempts). Tap Retry to try again.',
          { attemptCount },
        );
    const failed = completeLedgerFailure(item, item.lastError ?? message);
    await saveLedgerItem({ ...failed, abandoned: true });
    return 'abandoned';
  }

  if (!existing) {
    await saveLedgerItem(item);
  }

  const isUnconfirmed = isUploadUnconfirmed(existing);
  const refresh = refreshExisting || isUnconfirmed;
  const rounds = queuedRoundsOf(existing);
  const isManualCheck = force && decision === 'confirm';
  if (decision === 'upload') {
    const isSameFile = item.sentFingerprint === fingerprint;
    // Another file, or an upload the athlete asks for, starts its own rounds.
    const startsOver = force || item.abandoned || !isSameFile;
    item = {
      ...item,
      sentFingerprint: fingerprint,
      hasOlderFile: item.hasOlderFile || (isUnconfirmed && !isSameFile) || undefined,
      attemptCount: startsOver ? 0 : item.attemptCount,
      queuedRounds: startsOver ? 0 : rounds,
    };
  }
  if (refreshExisting) item = { ...item, remoteWorkoutId: isOwnCopy ? matched.id : undefined };
  const { attemptCount } = item;
  // Set before the upload: its answer can get lost.
  item = beginLedgerAttempt({ ...item, refreshPending: true });
  if (isManualCheck) item = { ...item, attemptCount };
  if (generation !== undefined && !isHealthSyncGenerationCurrent(generation)) return 'cancelled';
  await saveLedgerItem(item);

  try {
    let result = await uploadPlatformWorkout(session, {
      refreshExisting: refresh,
      ...(decision === 'confirm' ? { confirmOnly: true } : {}),
    });
    if (generation !== undefined && !isHealthSyncGenerationCurrent(generation)) return 'cancelled';
    if (decision === 'confirm') item = { ...item, canConfirm: result.confirmed != null };
    if (result.confirmed === 'unknown') {
      result = await uploadPlatformWorkout(session, { refreshExisting: refresh });
      if (generation !== undefined && !isHealthSyncGenerationCurrent(generation)) {
        return 'cancelled';
      }
    }
    if (result.queued) {
      if (result.duplicate && !result.remoteWorkoutId) {
        // The server already holds this workout — it just did not hand back an
        // id (e.g. the duplicate belongs to another source). Treat it as
        // converged instead of re-uploading it every 30 min forever (CW-463).
        item = completeLedgerSuccess(item, { serverDuplicateNoId: true });
        await saveLedgerItem(item);
        await markHealthSyncSuccess(item.lastSuccessAt);
        return 'synced';
      }
      item = completeLedgerPending(item);
      if (isManualCheck) item = { ...item, queuedRounds: rounds };
      await saveLedgerItem(item);
      // A manual sync can reach further back than the next pass, which has to follow this up.
      await rewindWatermark('workout', new Date(session.startedAt), session.platform);
      return 'pending';
    }
    const remoteWorkoutId = result.remoteWorkoutId ?? matched?.id;
    item = completeLedgerSuccess(item, {
      remoteWorkoutId,
      serverDuplicateNoId: (result.confirmed && !remoteWorkoutId) || undefined,
    });
    await saveLedgerItem(item);
    await markHealthSyncSuccess(item.lastSuccessAt);
    return 'synced';
  } catch (err) {
    if (generation !== undefined && !isHealthSyncGenerationCurrent(generation)) return 'cancelled';
    const message = err instanceof Error ? err.message : t('Upload failed');
    item = completeLedgerFailure(item, message);
    await saveLedgerItem(item);
    return 'failed';
  }
}

function countWorkout(result: SyncPassResult, status: WorkoutSyncStatus): void {
  if (status === 'skipped' || status === 'cancelled') return;
  result.workoutsAttempted += 1;
  if (status === 'synced') result.workoutsSynced += 1;
  else if (status === 'pending') result.workoutsPending += 1;
  // An abandoned item is terminal and recorded on its own ledger row —
  // it deliberately does not block watermark advancement (CW-463).
  else if (status === 'abandoned') result.workoutsAbandoned += 1;
  else result.workoutsFailed += 1;
}

/** This phone's copy on the server, for a workout that the phone may no longer have. */
function findOwnRemoteCopy(
  item: { id: string; platform: HealthPlatform },
  remotes: RemoteWorkouts,
) {
  const platformSessionId = item.id.replace(/^workout:/, '');
  return remotes.find((remote) =>
    isOwnRemoteCopy({ platform: item.platform, platformSessionId }, remote),
  );
}

/** A read that lacks the workout counts as a round, since a denied read looks the same. */
async function recordMissingWorkout(
  id: string,
  remotes: RemoteWorkouts,
  generation: number,
): Promise<WorkoutSyncStatus> {
  return ledgerItemLock(id, async () => {
    const item = await getLedgerItem(id);
    if (!isHealthSyncGenerationCurrent(generation)) return 'cancelled';
    if (!item || !isUploadUnconfirmed(item)) return 'skipped';
    const copy = findOwnRemoteCopy(item, remotes);
    if (copy && isProvenByCopy(item)) {
      await saveLedgerItem(completeLedgerSuccess(item, { remoteWorkoutId: copy.id }));
      return 'synced';
    }
    const decision = decideWorkoutUpload(item, {
      copy: 'none',
      force: false,
      refresh: false,
      now: Date.now(),
    });
    if (decision === 'wait') return 'pending';
    if (decision === 'giveUp' || decision === 'failed') {
      const failed = completeLedgerFailure(item, t('Workout no longer on device'));
      // Without its fingerprint, the file is sent again once the phone can read the workout.
      await saveLedgerItem({ ...failed, abandoned: true, sentFingerprint: undefined });
      return 'abandoned';
    }
    // Rounds stand for an accepted file. One without an answer has to be sent again.
    const sentFingerprint = queuedRoundsOf(item) > 0 ? item.sentFingerprint : undefined;
    await saveLedgerItem({ ...completeLedgerPending(item), sentFingerprint });
    return 'pending';
  });
}

/** Confirm uploads of workouts that the read window of the pass no longer reaches. */
async function confirmOlderWorkouts(
  platform: HealthPlatform,
  readIds: ReadonlySet<string>,
  { force, fullResync }: PassRequest,
  generation: number,
  result: SyncPassResult,
): Promise<void> {
  const isDue = (item: SyncLedgerItem) => {
    if (item.abandoned || !isUploadUnconfirmed(item)) return false;
    const now = Date.now();
    const decision = decideWorkoutUpload(item, { copy: 'none', force, refresh: false, now });
    return decision !== 'wait' && !(decision === 'failed' && item.status === 'failed');
  };
  const due = (await loadSyncLedger()).filter(
    (item) =>
      item.kind === 'workout' && item.platform === platform && !readIds.has(item.id) && isDue(item),
  );
  if (due.length === 0) return;

  const lookbackDays = Math.max(...due.map((item) => retryLookbackDays(item.startedAt)));
  const sessions = await readPlatformWorkouts({ lookbackDays });
  const sessionById = new Map(sessions.map((s) => [workoutLedgerId(s.platformSessionId), s]));
  const remotes = await fetchRemoteWorkoutsForMatch(lookbackDays);
  for (const { id } of due) {
    const session = sessionById.get(id);
    const status = session
      ? await syncWorkoutSession(session, remotes, force, generation, fullResync)
      : await recordMissingWorkout(id, remotes, generation);
    if (status === 'cancelled') {
      result.signedOutMidPass = true;
      return;
    }
    countWorkout(result, status);
  }
}

/** Move the watermark on, unless late data arrived while the pass was reading. */
async function advanceWatermark(
  kind: SyncLedgerKind,
  platform: HealthPlatform,
  readThrough: string,
  rewindsBefore: number,
  generation: number,
): Promise<void> {
  if (getRewindCount(kind, platform) !== rewindsBefore) return;
  if (!isHealthSyncGenerationCurrent(generation)) return;
  await setWatermark(kind, readThrough, platform);
}

type UploadListener = (batch: { wellness: boolean; workouts: boolean }) => void;
const uploadListeners = new Set<UploadListener>();
export function subscribeToHealthUploads(listener: UploadListener) {
  uploadListeners.add(listener);
  return () => {
    uploadListeners.delete(listener);
  };
}

function publishUploads(generation: number, wellness: boolean, workouts: boolean) {
  if ((wellness || workouts) && isHealthSyncGenerationCurrent(generation))
    uploadListeners.forEach((notify) => notify({ wellness, workouts }));
}

function startPass(request: PassRequest, generation: number): Promise<SyncPassResult> {
  const promise = performHealthSyncPass(request, generation)
    .then((result) => {
      publishUploads(generation, result.wellnessSynced > 0, result.workoutsSynced > 0);
      return result;
    })
    .finally(() => {
      inFlight = null;
    });
  inFlight = { request, generation, promise };
  return promise;
}

/**
 * Full sync pass. Single-flight — concurrent callers await the same promise, except when
 * they ask for more than the running pass does: those share one pass that follows it.
 * Incremental watermark reads by default; `fullResync` clears watermarks, backfills the
 * lookback window and refreshes workouts the server already has. Recent wellness days are
 * always re-read, and uploaded again when they changed.
 */
export async function runHealthSyncPass(
  options: { force?: boolean; fullResync?: boolean } = {},
): Promise<SyncPassResult> {
  const fullResync = options.fullResync === true;
  const request: PassRequest = { force: fullResync || options.force === true, fullResync };
  // Capture the generation this pass runs under. If sign-out bumps it mid-pass,
  // every write below is gated on it staying current — see isHealthSyncGenerationCurrent.
  const generation = healthSyncGeneration;

  if (!inFlight) return startPass(request, generation);

  const running = inFlight;
  if (
    running.generation === generation &&
    (running.request.force || !request.force) &&
    (running.request.fullResync || !request.fullResync)
  ) {
    return running.promise;
  }

  if (followUp?.generation === generation) {
    followUp.request.force ||= request.force;
    followUp.request.fullResync ||= request.fullResync;
    return followUp.promise;
  }

  const next: Omit<SyncPass, 'promise'> = { request, generation };
  const promise = (async () => {
    while (inFlight) await inFlight.promise.catch(() => undefined);
    if (followUp?.request === request) followUp = null;
    return startPass(request, generation);
  })();
  followUp = { ...next, promise };
  return promise;
}

async function performHealthSyncPass(
  options: PassRequest,
  generation: number,
): Promise<SyncPassResult> {
  const prefs = await loadHealthSyncPreferences();
  if (!prefs.syncEnabled) {
    return emptyResult({ skipped: true, reason: 'sync_disabled' });
  }
  if (!(await ensureAuthenticated())) {
    return emptyResult({ skipped: true, reason: 'not_authenticated' });
  }
  if (!onlineManager.isOnline()) {
    return emptyResult({ skipped: true, reason: 'offline' });
  }
  // Uploaded health data feeds AI coaching. The background task outlives the
  // permission gate, so every pass checks for itself.
  if (!(await isCurrentAccountGranted())) {
    return emptyResult({ skipped: true, reason: 'ai_consent_missing' });
  }
  if (!isHealthSyncGenerationCurrent(generation)) {
    return emptyResult({ skipped: true, reason: 'signed_out', signedOutMidPass: true });
  }

  if (options.fullResync) {
    await clearWatermarks();
  }

  const { force, fullResync } = options;
  const result = emptyResult({ skipped: false });
  const platform = currentPlatform();
  const passStartedAt = Date.now();
  const passEndedAt = new Date(passStartedAt).toISOString();

  try {
    const rewindsBefore = platform ? getRewindCount('wellness', platform) : 0;
    const wellnessWindow = await resolveReadWindow('wellness', {
      force,
      fullResync,
      lookbackDays: LOOKBACK_DAYS,
    });
    const samples = await readPlatformWellness(wellnessWindow);
    let wellnessFoundData = false;
    for (const sample of samples) {
      if (!sampleHasMetrics(sample)) continue;
      wellnessFoundData = true;
      result.foundLocalData = true;
      // A wider automatic read must not turn Sync now into Resync all.
      const retry =
        force &&
        (fullResync ||
          sample.date >= yesterdayYmd() ||
          (await getLedgerItem(wellnessLedgerId(sample.date)))?.status === 'failed');
      const status = await syncWellnessSample(sample, retry, generation);
      if (status === 'skipped') continue;
      if (status === 'cancelled') {
        result.signedOutMidPass = true;
        return result;
      }
      result.wellnessAttempted += 1;
      if (status === 'synced') result.wellnessSynced += 1;
      else result.wellnessFailed += 1;
    }
    // Advance watermark only after a successful push so failures retry next pass,
    // and only when the read actually surfaced usable data — an empty result can
    // mean the platform store is silently denying/unavailable rather than "nothing
    // new happened", and advancing on that would permanently skip the gap once
    // permission is later granted (see foundLocalData doc above). Also gated on
    // the sign-out generation staying current, so a stale pass can't write after
    // sign-out has cleared the ledger.
    if (wellnessFoundData && result.wellnessAttempted === 0) {
      // Everything on the phone is on the server already.
      if (isHealthSyncGenerationCurrent(generation)) await markHealthSyncSuccess();
    }
    if (
      platform &&
      result.wellnessFailed === 0 &&
      wellnessFoundData &&
      isHealthSyncGenerationCurrent(generation)
    ) {
      await advanceWatermark('wellness', platform, passEndedAt, rewindsBefore, generation);
      if (!wellnessWindow.from) await markWideRead('wellness', platform, passStartedAt);
    }
  } catch (err) {
    result.wellnessPassError = true;
    console.warn('[HealthSync] wellness pass error', err instanceof Error ? err.message : 'error');
  }

  if (!isHealthSyncGenerationCurrent(generation)) {
    result.signedOutMidPass = true;
    return result;
  }

  if (prefs.syncWorkouts) {
    try {
      const rewindsBefore = platform ? getRewindCount('workout', platform) : 0;
      const workoutWindow = await resolveReadWindow('workout', {
        force,
        fullResync,
        lookbackDays: LOOKBACK_DAYS,
      });
      const sessions = await readPlatformWorkouts(workoutWindow);
      const workoutsFoundData = sessions.length > 0;
      if (workoutsFoundData) result.foundLocalData = true;
      let remotes: RemoteWorkouts | undefined;
      for (const session of sessions) {
        const id = workoutLedgerId(session.platformSessionId);
        const existing = await getLedgerItem(id);
        const isConverged = isWorkoutLedgerConverged(existing);
        // As for wellness: only Resync all sends an older workout again that the server had.
        const retry =
          force &&
          (fullResync ||
            !isConverged ||
            localDateYmd(new Date(session.startedAt)) >= yesterdayYmd());
        if (!retry && isConverged) continue;
        remotes ??= await fetchRemoteWorkoutsForMatch(LOOKBACK_DAYS);
        if (!isHealthSyncGenerationCurrent(generation)) {
          result.signedOutMidPass = true;
          return result;
        }
        if (!existing) {
          await saveLedgerItem(
            seedNeedsSync('workout', {
              id,
              kind: 'workout',
              platform: session.platform,
              title: workoutHistoryTitle(session),
              startedAt: session.startedAt,
            }),
          );
        }
        const status = await syncWorkoutSession(session, remotes, retry, generation, fullResync);
        if (status === 'cancelled') {
          result.signedOutMidPass = true;
          return result;
        }
        countWorkout(result, status);
      }
      // Same rule as wellness: only advance once the read actually returned
      // sessions, not merely "nothing failed" — an empty read may just mean
      // permission was denied or the store was unavailable this pass. Also
      // gated on the sign-out generation staying current.
      if (
        platform &&
        result.workoutsFailed === 0 &&
        result.workoutsPending === 0 &&
        workoutsFoundData &&
        isHealthSyncGenerationCurrent(generation)
      ) {
        await advanceWatermark('workout', platform, passEndedAt, rewindsBefore, generation);
      }
      if (
        platform &&
        !workoutWindow.from &&
        result.workoutsFailed === 0 &&
        workoutsFoundData &&
        isHealthSyncGenerationCurrent(generation)
      ) {
        await markWideRead('workout', platform, passStartedAt);
      }
      if (platform) {
        const readIds = new Set(sessions.map((s) => workoutLedgerId(s.platformSessionId)));
        await confirmOlderWorkouts(platform, readIds, options, generation, result);
      }
    } catch (err) {
      result.workoutPassError = true;
      console.warn('[HealthSync] workout pass error', err instanceof Error ? err.message : 'error');
    }
  }

  return result;
}

/** Hard cap on how far back a manual retry may widen the platform read. */
const MAX_RETRY_LOOKBACK_DAYS = 400;

/** Parse a ledger anchor (`YYYY-MM-DD` local date or ISO timestamp) as a local day. */
function parseLedgerAnchor(anchor: string): Date | null {
  const ymd = /^(\d{4})-(\d{2})-(\d{2})$/.exec(anchor);
  if (ymd) {
    return new Date(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3]));
  }
  const parsed = new Date(anchor);
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}

/**
 * Lookback a manual retry needs so the platform read actually reaches the item's
 * own date. The ledger keeps 90 wellness days / 100 workouts, far beyond the
 * 14-day pass lookback, so retrying an older item used to read a window that
 * could never contain it and always threw "No on-device metrics for that day"
 * (CW-462). Readers treat `lookbackDays` as the floor of their window, so
 * widening it here is enough for both HealthKit and Health Connect.
 */
export function retryLookbackDays(anchor: string | undefined, now: Date = new Date()): number {
  if (!anchor) return LOOKBACK_DAYS;
  const anchorDate = parseLedgerAnchor(anchor);
  if (!anchorDate) return LOOKBACK_DAYS;
  const startOfAnchor = new Date(anchorDate);
  startOfAnchor.setHours(0, 0, 0, 0);
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const days =
    Math.floor((startOfToday.getTime() - startOfAnchor.getTime()) / (24 * 60 * 60 * 1000)) + 1;
  if (!Number.isFinite(days)) return LOOKBACK_DAYS;
  // +1 day of slack so a session started near local midnight stays inside.
  return Math.min(MAX_RETRY_LOOKBACK_DAYS, Math.max(LOOKBACK_DAYS, days + 1));
}

/**
 * Fail a manual retry *visibly*: the reason is written to the item's lastError
 * so the Sync history row explains itself, and re-thrown so the caller can
 * surface it too. Without this, precondition failures were invisible — the user
 * tapped Retry, felt an error haptic, and nothing on screen ever changed.
 */
async function failLedgerItemWith(
  item: SyncLedgerItem,
  message: string,
  generation: number,
): Promise<never> {
  try {
    if (isHealthSyncGenerationCurrent(generation)) {
      await saveLedgerItem(completeLedgerFailure(item, message));
    }
  } catch {
    // Persisting the reason is best-effort — the throw below still surfaces it.
  }
  throw new Error(message);
}

async function throwLedgerFailure(id: string): Promise<never> {
  const updated = await getLedgerItem(id);
  throw new Error(updated?.lastError ?? 'Sync failed');
}

async function assertAiConsent(): Promise<void> {
  if (!(await isCurrentAccountGranted())) {
    throw new Error('Allow AI coaching in Settings first');
  }
}

async function assertWorkoutSyncAllowed(): Promise<void> {
  const prefs = await loadHealthSyncPreferences();
  if (!prefs.syncEnabled) {
    throw new Error('Enable Sync to Coach Watts first');
  }
  if (!prefs.syncWorkouts) {
    throw new Error('Enable Sync workouts first');
  }
  if (!(await ensureAuthenticated())) {
    throw new Error('Sign in to sync');
  }
  if (!onlineManager.isOnline()) {
    throw new Error('No internet connection');
  }
  await assertAiConsent();
}

export async function retryLedgerItem(id: string): Promise<void> {
  return trackManualSync(retryLedgerItemImpl(id));
}

async function retryLedgerItemImpl(id: string): Promise<void> {
  // Capture the generation this manual retry runs under. Threaded through the
  // sync helpers below so a sign-out mid-retry cancels the write instead of
  // racing clearHealthSyncOnSignOut — see isHealthSyncGenerationCurrent.
  const generation = getHealthSyncGeneration();

  const prefs = await loadHealthSyncPreferences();
  if (!prefs.syncEnabled) {
    throw new Error('Enable Sync to Coach Watts first');
  }
  if (!(await ensureAuthenticated())) {
    throw new Error('Sign in to sync');
  }
  if (!onlineManager.isOnline()) {
    throw new Error('No internet connection');
  }
  await assertAiConsent();

  const item = await getLedgerItem(id);
  if (!item) throw new Error('Sync item not found');

  if (item.kind === 'wellness') {
    if (!item.localDate)
      throw await failLedgerItemWith(item, t('Missing wellness date'), generation);
    // Widen the read so it covers this item's own day, not just the pass window.
    const lookbackDays = retryLookbackDays(item.localDate);
    const samples = await readPlatformWellness({ lookbackDays });
    if (!isHealthSyncGenerationCurrent(generation)) return;
    const sample = samples.find((s) => s.date === item.localDate);
    if (!sample || !sampleHasMetrics(sample)) {
      throw await failLedgerItemWith(item, t('No on-device metrics for that day'), generation);
    }
    const status = await syncWellnessSample(sample, true, generation);
    publishUploads(generation, status === 'synced', false);
    if (status === 'failed') await throwLedgerFailure(id);
    return;
  }

  if (!prefs.syncWorkouts) {
    throw new Error('Enable Sync workouts first');
  }
  const lookbackDays = retryLookbackDays(item.startedAt);
  const sessions = await readPlatformWorkouts({ lookbackDays });
  if (!isHealthSyncGenerationCurrent(generation)) return;
  const sessionId = id.replace(/^workout:/, '');
  const session = sessions.find((s) => s.platformSessionId === sessionId);
  if (!session) {
    const listed = await fetchRemoteWorkoutsForMatch(lookbackDays).catch(() => []);
    if (!isHealthSyncGenerationCurrent(generation)) return;
    const copy = findOwnRemoteCopy(item, listed);
    if (!copy || !isProvenByCopy(item)) {
      throw await failLedgerItemWith(item, t('Workout no longer on device'), generation);
    }
    await saveLedgerItem(completeLedgerSuccess(item, { remoteWorkoutId: copy.id }));
    publishUploads(generation, false, true);
    return;
  }
  const remotes = await fetchRemoteWorkoutsForMatch(lookbackDays);
  const status = await syncWorkoutSession(session, remotes, true, generation, true);
  publishUploads(generation, false, status === 'synced');
  if (status === 'failed' || status === 'abandoned') await throwLedgerFailure(id);
}

/**
 * Sync (or force resync) a single on-device workout by platform session id.
 */
export async function syncWorkoutByPlatformSessionId(
  platformSessionId: string,
  options: { force?: boolean } = {},
): Promise<void> {
  return trackManualSync(syncWorkoutByPlatformSessionIdImpl(platformSessionId, options));
}

async function syncWorkoutByPlatformSessionIdImpl(
  platformSessionId: string,
  options: { force?: boolean } = {},
): Promise<void> {
  const generation = getHealthSyncGeneration();

  await assertWorkoutSyncAllowed();

  const session = await findPlatformWorkoutSession(platformSessionId);
  if (!session) throw new Error('Workout no longer on device');

  const remotes = await fetchRemoteWorkoutsForMatch(LOOKBACK_DAYS);
  const force = options.force === true;
  const status = await syncWorkoutSession(session, remotes, force, generation, force);
  publishUploads(generation, false, status === 'synced');
  if (status === 'failed' || status === 'abandoned') {
    await throwLedgerFailure(workoutLedgerId(platformSessionId));
  }
}

export type SyncUnsyncedWorkoutsResult = {
  attempted: number;
  synced: number;
  failed: number;
  pending: number;
};

/** Sync only inventory rows that are needs_sync / failed / pending. */
export async function syncUnsyncedWorkouts(): Promise<SyncUnsyncedWorkoutsResult> {
  return trackManualSync(syncUnsyncedWorkoutsImpl());
}

const UNREADABLE_WORKOUT_ERROR = t('Workout is no longer readable on this device');

/**
 * Write the reason a listed workout could not be re-read onto its ledger row, unless this
 * phone's copy on the server shows that it arrived.
 */
async function recordUnreadableWorkout(
  row: { platformSessionId: string; platform: HealthPlatform; title: string; startedAt: string },
  remotes: RemoteWorkouts,
  generation: number,
): Promise<'synced' | 'failed'> {
  const id = workoutLedgerId(row.platformSessionId);
  const existing = await getLedgerItem(id);
  const item =
    existing ??
    seedNeedsSync('workout', {
      id,
      kind: 'workout',
      platform: row.platform,
      title: row.title,
      startedAt: row.startedAt,
    });
  const listed = findOwnRemoteCopy(item, remotes);
  const copy = isProvenByCopy(item) ? listed : undefined;
  if (isHealthSyncGenerationCurrent(generation)) {
    await saveLedgerItem(
      copy
        ? completeLedgerSuccess(item, { remoteWorkoutId: copy.id })
        : completeLedgerFailure(item, UNREADABLE_WORKOUT_ERROR),
    );
  }
  return copy ? 'synced' : 'failed';
}

async function syncUnsyncedWorkoutsImpl(): Promise<SyncUnsyncedWorkoutsResult> {
  const generation = getHealthSyncGeneration();

  await assertWorkoutSyncAllowed();

  const [rows, sessions, remotes] = await Promise.all([
    listRecentPlatformWorkoutsWithStatus(),
    readPlatformWorkouts({ lookbackDays: LOOKBACK_DAYS }),
    fetchRemoteWorkoutsForMatch(LOOKBACK_DAYS),
  ]);
  const sessionById = new Map(sessions.map((s) => [s.platformSessionId, s]));
  const targets = rows.filter((row) => isUnsyncedRecentStatus(row.status));
  const result: SyncUnsyncedWorkoutsResult = {
    attempted: 0,
    synced: 0,
    failed: 0,
    pending: 0,
  };

  try {
    for (const row of targets) {
      if (!isHealthSyncGenerationCurrent(generation)) break;
      const session = sessionById.get(row.platformSessionId);
      result.attempted += 1;
      if (!session) {
        // Record *why* on the row itself — otherwise "Sync all" reports that some
        // workouts could not be synced while every row still reads needs_sync
        // with no explanation (CW-465).
        result[await recordUnreadableWorkout(row, remotes, generation)] += 1;
        continue;
      }
      const status = await syncWorkoutSession(session, remotes, true, generation);
      if (status === 'cancelled') {
        result.attempted -= 1;
        break;
      }
      if (status === 'synced' || status === 'skipped') result.synced += 1;
      else if (status === 'pending') result.pending += 1;
      else result.failed += 1;
    }
    return result;
  } finally {
    publishUploads(generation, false, result.synced > 0);
  }
}
