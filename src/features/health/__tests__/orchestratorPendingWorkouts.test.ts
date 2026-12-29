import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));

vi.mock('@tanstack/react-query', () => ({
  onlineManager: { isOnline: () => true },
}));

vi.mock('@/src/features/ai-consent/aiConsent', () => ({
  isCurrentAccountGranted: vi.fn(async () => true),
}));

vi.mock('@/src/auth/tokenStorage', () => ({
  loadTokens: vi.fn(async () => ({ accessToken: 'token-123' })),
}));

vi.mock('../syncPreferences', () => ({
  loadHealthSyncPreferences: vi.fn(async () => ({
    syncEnabled: true,
    syncWorkouts: true,
    workoutsDefaultApplied: true,
  })),
  markHealthSyncSuccess: vi.fn(async () => {}),
}));

vi.mock('../fetchRemoteWorkouts', () => ({
  fetchRemoteWorkoutsForMatch: vi.fn(async () => []),
}));

vi.mock('../uploadWellness', () => ({
  uploadWellnessPayload: vi.fn(async () => {}),
}));

const uploadPlatformWorkout = vi.fn(async () => ({
  queued: true,
  duplicate: false,
  remoteWorkoutId: undefined as string | undefined,
}));
vi.mock('../uploadWorkout', () => ({
  uploadPlatformWorkout: (...args: unknown[]) =>
    uploadPlatformWorkout(...(args as Parameters<typeof uploadPlatformWorkout>)),
}));

const readPlatformWellness = vi.fn(async () => [] as unknown[]);
const readPlatformWorkouts = vi.fn(async () => [] as unknown[]);
vi.mock('../readers', () => ({
  readPlatformWellness: (...args: Parameters<typeof readPlatformWellness>) =>
    readPlatformWellness(...args),
  readPlatformWorkouts: (...args: Parameters<typeof readPlatformWorkouts>) =>
    readPlatformWorkouts(...args),
}));

const setWatermark = vi.fn(async () => {});
vi.mock('../watermarks', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../watermarks')>();
  return {
    ...actual,
    setWatermark: (...args: Parameters<typeof setWatermark>) => setWatermark(...args),
  };
});

import AsyncStorage from '@react-native-async-storage/async-storage';

import { _resetSyncLedgerForTests, getLedgerItem } from '../ledger';
import { workoutLedgerId } from '../ledgerHelpers';
import { runHealthSyncPass, subscribeToHealthUploads } from '../orchestrator';
import { _resetWatermarksForTests } from '../watermarks';

const SESSION = {
  platformSessionId: 'sess-dup',
  platform: 'healthkit' as const,
  startedAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
  durationSec: 3600,
};
const LEDGER_ID = workoutLedgerId(SESSION.platformSessionId);

afterEach(() => vi.useRealTimers());

describe('workout uploads that come back queued (CW-463)', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    await AsyncStorage.clear();
    _resetSyncLedgerForTests();
    _resetWatermarksForTests();
    readPlatformWellness.mockResolvedValue([]);
    readPlatformWorkouts.mockResolvedValue([SESSION]);
  });

  it('treats duplicate-without-id as synced and stops re-uploading it', async () => {
    uploadPlatformWorkout.mockResolvedValue({
      queued: true,
      duplicate: true,
      remoteWorkoutId: undefined,
    });

    const notify = vi.fn();
    const unsubscribe = subscribeToHealthUploads(notify);
    const first = await runHealthSyncPass();
    expect(first.workoutsSynced).toBe(1);
    expect(first.workoutsPending).toBe(0);

    const item = await getLedgerItem(LEDGER_ID);
    expect(item?.status).toBe('synced');
    expect(item?.serverDuplicateNoId).toBe(true);

    // Watermark may advance because nothing is pending/failed any more.
    expect(setWatermark).toHaveBeenCalledWith('workout', expect.any(String), 'healthkit');

    // A later pass must not upload it again.
    uploadPlatformWorkout.mockClear();
    await runHealthSyncPass();
    unsubscribe();
    expect(notify).toHaveBeenCalledExactlyOnceWith({ workouts: true, wellness: false });
    expect(uploadPlatformWorkout).not.toHaveBeenCalled();
  });

  it('sends an older workout that was deleted on the web again only with Resync all', async () => {
    const startedAt = new Date(Date.now() - 9 * 24 * 60 * 60 * 1000).toISOString();
    readPlatformWorkouts.mockResolvedValue([{ ...SESSION, startedAt }]);
    uploadPlatformWorkout.mockResolvedValue({
      queued: false,
      duplicate: false,
      remoteWorkoutId: 'w1',
    });
    await runHealthSyncPass();
    await runHealthSyncPass({ force: true });
    expect(uploadPlatformWorkout).toHaveBeenCalledTimes(1);
    await runHealthSyncPass({ fullResync: true });
    expect(uploadPlatformWorkout).toHaveBeenCalledTimes(2);
  });

  it('abandons a workout the server keeps queueing without an id so the watermark can advance', async () => {
    uploadPlatformWorkout.mockResolvedValue({
      queued: true,
      duplicate: false,
      remoteWorkoutId: undefined,
    });

    // Round 1: uploaded, server queued it without an id.
    const first = await runHealthSyncPass();
    expect(first.workoutsPending).toBe(1);
    expect(setWatermark).not.toHaveBeenCalledWith('workout', expect.any(String), 'healthkit');

    // Checks by hand don't use up the automatic rounds.
    for (let check = 0; check < 6; check++) await runHealthSyncPass({ force: true });
    expect(await getLedgerItem(LEDGER_ID)).toMatchObject({ status: 'pending', queuedRounds: 1 });

    const now = Date.now();
    vi.useFakeTimers({ toFake: ['Date'], now });
    for (let round = 1; round <= 3; round++) {
      vi.setSystemTime(now + round * 31 * 60 * 1000);
      expect((await runHealthSyncPass()).workoutsPending).toBe(1);
    }

    setWatermark.mockClear();
    uploadPlatformWorkout.mockClear();

    // The server still gets its time for the last upload.
    expect((await runHealthSyncPass()).workoutsPending).toBe(1);

    // Then an unforced pass asks one last time.
    vi.setSystemTime(now + 4 * 31 * 60 * 1000);
    expect((await runHealthSyncPass()).workoutsPending).toBe(1);
    expect(uploadPlatformWorkout).toHaveBeenCalledTimes(1);

    // It gives up rather than re-uploading forever.
    const last = await runHealthSyncPass();
    expect(uploadPlatformWorkout).toHaveBeenCalledTimes(1);
    expect(last.workoutsAbandoned).toBe(1);
    expect(last.workoutsPending).toBe(0);
    expect(last.workoutsFailed).toBe(0);
    expect(setWatermark).toHaveBeenCalledWith('workout', expect.any(String), 'healthkit');

    const item = await getLedgerItem(LEDGER_ID);
    expect(item?.status).toBe('failed');
    expect(item?.lastError).toContain('never returned an id');

    // And stays given up: the read overlap hands the session to every later pass.
    expect((await runHealthSyncPass()).workoutsAbandoned).toBe(1);
    expect(uploadPlatformWorkout).toHaveBeenCalledTimes(1);
  });
});
