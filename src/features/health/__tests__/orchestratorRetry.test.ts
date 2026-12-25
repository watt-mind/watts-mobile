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

const fetchRemoteWorkoutsForMatch = vi.fn(async (_lookbackDays?: number) => [] as unknown[]);
vi.mock('../fetchRemoteWorkouts', () => ({
  fetchRemoteWorkoutsForMatch: (...args: Parameters<typeof fetchRemoteWorkoutsForMatch>) =>
    fetchRemoteWorkoutsForMatch(...args),
}));

vi.mock('../uploadWellness', () => ({
  uploadWellnessPayload: vi.fn(async () => {}),
}));

const uploadPlatformWorkout = vi.fn(
  async (
    ..._args: unknown[]
  ): Promise<{ queued: boolean; remoteWorkoutId?: string; confirmed?: string }> => ({
    queued: false,
    remoteWorkoutId: 'r1',
  }),
);
vi.mock('../uploadWorkout', () => ({
  uploadPlatformWorkout: (...args: unknown[]) => uploadPlatformWorkout(...args),
}));

type ReadWindowArg = { lookbackDays?: number; from?: Date } | number | undefined;
const readPlatformWellness = vi.fn(async (_window?: ReadWindowArg) => [] as unknown[]);
const readPlatformWorkouts = vi.fn(async (_window?: ReadWindowArg) => [] as unknown[]);
vi.mock('../readers', () => ({
  readPlatformWellness: (...args: Parameters<typeof readPlatformWellness>) =>
    readPlatformWellness(...args),
  readPlatformWorkouts: (...args: Parameters<typeof readPlatformWorkouts>) =>
    readPlatformWorkouts(...args),
}));

import AsyncStorage from '@react-native-async-storage/async-storage';

import { _resetSyncLedgerForTests, getLedgerItem, saveLedgerItem } from '../ledger';
import { seedNeedsSync, wellnessLedgerId, workoutLedgerId } from '../ledgerHelpers';
import { localDateYmd } from '@/src/lib/date';
import { platformWorkoutExternalId } from '../matchRemoteWorkout';
import {
  bumpHealthSyncGeneration,
  retryLedgerItem,
  retryLookbackDays,
  runHealthSyncPass,
  syncWorkoutByPlatformSessionId,
} from '../orchestrator';
import type { PlatformWorkoutSession } from '../types';
import { _resetWatermarksForTests, getWatermark, setWatermark } from '../watermarks';
import { LOOKBACK_DAYS } from '../types';

function ymdDaysAgo(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return localDateYmd(d);
}

function isoDaysAgo(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  d.setHours(9, 0, 0, 0);
  return d.toISOString();
}

describe('retryLookbackDays', () => {
  it('keeps the default pass window for recent items', () => {
    expect(retryLookbackDays(ymdDaysAgo(0))).toBe(LOOKBACK_DAYS);
    expect(retryLookbackDays(ymdDaysAgo(5))).toBe(LOOKBACK_DAYS);
    expect(retryLookbackDays(undefined)).toBe(LOOKBACK_DAYS);
  });

  // CW-462: retention keeps 90 wellness days, so a retry must reach past the
  // 14-day pass window rather than always throwing "no metrics for that day".
  it('widens far enough to cover an item older than the pass window', () => {
    expect(retryLookbackDays(ymdDaysAgo(60))).toBeGreaterThan(60);
    expect(retryLookbackDays(isoDaysAgo(45))).toBeGreaterThan(45);
  });

  it('caps the widened window', () => {
    expect(retryLookbackDays(ymdDaysAgo(5000))).toBe(400);
  });

  it('ignores an unparseable anchor', () => {
    expect(retryLookbackDays('not-a-date')).toBe(LOOKBACK_DAYS);
  });
});

describe('retryLedgerItem read window', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    _resetSyncLedgerForTests();
    readPlatformWellness.mockResolvedValue([]);
    readPlatformWorkouts.mockResolvedValue([]);
    fetchRemoteWorkoutsForMatch.mockResolvedValue([]);
  });

  it('reads a window that covers an old wellness day and syncs it', async () => {
    const date = ymdDaysAgo(60);
    const id = wellnessLedgerId(date);
    await saveLedgerItem(
      seedNeedsSync('wellness', {
        id,
        kind: 'wellness',
        platform: 'healthkit',
        title: date,
        localDate: date,
      }),
    );
    readPlatformWellness.mockResolvedValue([{ date, platform: 'healthkit', steps: 5000 }]);

    await retryLedgerItem(id);

    const window = readPlatformWellness.mock.calls[0]?.[0] as { lookbackDays: number };
    expect(window.lookbackDays).toBeGreaterThan(60);
    expect((await getLedgerItem(id))?.status).toBe('synced');
  });

  it('records the reason on the item when the day is truly unreadable', async () => {
    const date = ymdDaysAgo(30);
    const id = wellnessLedgerId(date);
    await saveLedgerItem(
      seedNeedsSync('wellness', {
        id,
        kind: 'wellness',
        platform: 'healthkit',
        title: date,
        localDate: date,
      }),
    );
    readPlatformWellness.mockResolvedValue([]);

    await expect(retryLedgerItem(id)).rejects.toThrow('No on-device metrics for that day');

    const item = await getLedgerItem(id);
    expect(item?.status).toBe('failed');
    expect(item?.lastError).toBe('No on-device metrics for that day');
  });

  it('widens the workout read + remote match window to the session date', async () => {
    const startedAt = isoDaysAgo(50);
    const id = workoutLedgerId('sess-1');
    await saveLedgerItem(
      seedNeedsSync('workout', {
        id,
        kind: 'workout',
        platform: 'healthkit',
        title: 'Ride',
        startedAt,
      }),
    );
    readPlatformWorkouts.mockResolvedValue([
      { platformSessionId: 'sess-1', platform: 'healthkit', startedAt, durationSec: 3600 },
    ]);

    await retryLedgerItem(id);

    const window = readPlatformWorkouts.mock.calls[0]?.[0] as { lookbackDays: number };
    expect(window.lookbackDays).toBeGreaterThan(50);
    expect(fetchRemoteWorkoutsForMatch).toHaveBeenCalledWith(window.lookbackDays);
    expect((await getLedgerItem(id))?.status).toBe('synced');
  });

  it('records the reason when the workout is no longer on device', async () => {
    const startedAt = isoDaysAgo(20);
    const id = workoutLedgerId('sess-gone');
    await saveLedgerItem(
      seedNeedsSync('workout', {
        id,
        kind: 'workout',
        platform: 'healthkit',
        title: 'Ride',
        startedAt,
      }),
    );
    readPlatformWorkouts.mockResolvedValue([]);

    await expect(retryLedgerItem(id)).rejects.toThrow('Workout no longer on device');

    const item = await getLedgerItem(id);
    expect(item?.status).toBe('failed');
    expect(item?.lastError).toBe('Workout no longer on device');
  });
});

describe('workouts the server already has', () => {
  const session: PlatformWorkoutSession = {
    platformSessionId: 'sess-9',
    platform: 'healthkit',
    startedAt: isoDaysAgo(1),
    durationSec: 3600,
  };
  const remote = {
    id: 'remote-9',
    date: session.startedAt,
    durationSec: 3600,
    externalId: platformWorkoutExternalId(session),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    await AsyncStorage.clear();
    _resetSyncLedgerForTests();
    _resetWatermarksForTests();
    readPlatformWellness.mockResolvedValue([]);
    readPlatformWorkouts.mockResolvedValue([session]);
    fetchRemoteWorkoutsForMatch.mockResolvedValue([remote]);
  });

  it('are not uploaded by an automatic pass or by Sync now', async () => {
    await runHealthSyncPass();
    await runHealthSyncPass({ force: true });
    expect(uploadPlatformWorkout).not.toHaveBeenCalled();
  });

  it('are looked up only when a workout is not settled yet', async () => {
    await runHealthSyncPass();
    expect(fetchRemoteWorkoutsForMatch).toHaveBeenCalledTimes(1);
    await runHealthSyncPass();
    readPlatformWorkouts.mockResolvedValue([]);
    await runHealthSyncPass();
    expect(fetchRemoteWorkoutsForMatch).toHaveBeenCalledTimes(1);
  });

  it('are refreshed by a full resync and by a retry', async () => {
    await runHealthSyncPass({ fullResync: true });
    expect(uploadPlatformWorkout).toHaveBeenLastCalledWith(session, { refreshExisting: true });
    await retryLedgerItem(workoutLedgerId(session.platformSessionId));
    expect(uploadPlatformWorkout).toHaveBeenCalledTimes(2);
    expect(uploadPlatformWorkout).toHaveBeenLastCalledWith(session, { refreshExisting: true });
  });

  describe('while a refresh is not confirmed', () => {
    const id = workoutLedgerId(session.platformSessionId);
    const later = (minutes: number) => vi.setSystemTime(Date.now() + minutes * 60_000);
    const queued = { queued: true, remoteWorkoutId: 'remote-9' };

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] });
    });
    afterEach(() => {
      vi.useRealTimers();
      uploadPlatformWorkout.mockReset();
      uploadPlatformWorkout.mockResolvedValue({ queued: false, remoteWorkoutId: 'r1' });
    });

    it('confirm it by uploading the file once more after the cooldown', async () => {
      uploadPlatformWorkout.mockResolvedValueOnce(queued);
      expect(await runHealthSyncPass({ fullResync: true })).toMatchObject({ workoutsPending: 1 });
      expect(await runHealthSyncPass()).toMatchObject({ workoutsPending: 1 });
      expect(uploadPlatformWorkout).toHaveBeenCalledTimes(1);

      later(31);
      expect(await runHealthSyncPass()).toMatchObject({ workoutsSynced: 1 });
      expect(uploadPlatformWorkout).toHaveBeenLastCalledWith(session, {
        refreshExisting: true,
        confirmOnly: true,
      });
      expect((await getLedgerItem(id))?.refreshPending).toBeUndefined();

      later(31);
      await runHealthSyncPass();
      expect(uploadPlatformWorkout).toHaveBeenCalledTimes(2);
    });

    it('try again after a failed upload instead of trusting the older copy', async () => {
      uploadPlatformWorkout.mockRejectedValueOnce(new Error('network down'));
      await runHealthSyncPass({ fullResync: true });
      expect((await getLedgerItem(id))?.status).toBe('failed');
      await runHealthSyncPass();
      expect(uploadPlatformWorkout).toHaveBeenCalledTimes(2);
      expect((await getLedgerItem(id))?.status).toBe('synced');
    });

    it('give up after a few rounds and stay failed', async () => {
      uploadPlatformWorkout.mockResolvedValue(queued);
      await runHealthSyncPass({ fullResync: true });
      for (let round = 0; round < 6; round++) {
        later(31);
        await runHealthSyncPass();
      }
      expect(uploadPlatformWorkout).toHaveBeenCalledTimes(5);
      expect(await getLedgerItem(id)).toMatchObject({ status: 'failed', abandoned: true });
    });

    const reverted = { ...session, activeCalories: 600 };
    const corrected = { ...session, activeCalories: 400 };

    it.each([{ force: true }, {}])('send a file that was changed back again (%o)', async (how) => {
      uploadPlatformWorkout.mockResolvedValueOnce(queued);
      readPlatformWorkouts.mockResolvedValue([corrected]);
      await runHealthSyncPass({ fullResync: true });

      readPlatformWorkouts.mockResolvedValue([reverted]);
      later(31);
      await runHealthSyncPass(how);
      expect(uploadPlatformWorkout).toHaveBeenLastCalledWith(reverted, { refreshExisting: true });
      expect((await getLedgerItem(id))?.status).toBe('synced');
    });

    it('do not ask about a file when a different one may have arrived after it', async () => {
      uploadPlatformWorkout.mockResolvedValueOnce(queued);
      readPlatformWorkouts.mockResolvedValue([reverted]);
      await runHealthSyncPass({ fullResync: true });
      uploadPlatformWorkout.mockRejectedValueOnce(new Error('timeout'));
      readPlatformWorkouts.mockResolvedValue([corrected]);
      await runHealthSyncPass({ force: true });

      readPlatformWorkouts.mockResolvedValue([reverted]);
      await runHealthSyncPass({ force: true });
      expect(uploadPlatformWorkout).toHaveBeenLastCalledWith(reverted, { refreshExisting: true });
    });

    it('find an import that finished during the last wait', async () => {
      uploadPlatformWorkout.mockResolvedValue({ ...queued, confirmed: 'queued' });
      await runHealthSyncPass({ fullResync: true });
      for (let check = 0; check < 5; check++) await runHealthSyncPass({ force: true });
      for (const minutes of [31, 61, 121, 241, 481]) {
        later(minutes);
        expect(await runHealthSyncPass()).toMatchObject({ workoutsPending: 1 });
      }
      uploadPlatformWorkout.mockResolvedValue({
        queued: false,
        remoteWorkoutId: 'remote-9',
        confirmed: 'stored',
      });
      later(961);
      expect(await runHealthSyncPass()).toMatchObject({ workoutsSynced: 1 });
      expect((await getLedgerItem(id))?.status).toBe('synced');
    });

    it('stay open while the phone cannot read the workout, and go on when it can', async () => {
      uploadPlatformWorkout.mockResolvedValue(queued);
      await runHealthSyncPass({ fullResync: true });
      readPlatformWorkouts.mockResolvedValue([]);
      later(31);
      expect(await runHealthSyncPass()).toMatchObject({ workoutsPending: 1, workoutsSynced: 0 });
      for (let round = 0; round < 5; round++) {
        later(31);
        await runHealthSyncPass();
      }
      expect(await getLedgerItem(id)).toMatchObject({ status: 'failed', abandoned: true });
      expect(uploadPlatformWorkout).toHaveBeenCalledTimes(1);

      readPlatformWorkouts.mockResolvedValue([session]);
      uploadPlatformWorkout.mockResolvedValue({ queued: false, remoteWorkoutId: 'remote-9' });
      later(31);
      expect(await runHealthSyncPass()).toMatchObject({ workoutsSynced: 1 });
      expect(uploadPlatformWorkout).toHaveBeenLastCalledWith(session, { refreshExisting: true });
    });

    it('ask once more before giving up', async () => {
      for (let round = 0; round < 3; round++) uploadPlatformWorkout.mockResolvedValueOnce(queued);
      await runHealthSyncPass({ fullResync: true });
      for (let round = 0; round < 3; round++) {
        later(31);
        await runHealthSyncPass();
      }
      expect(uploadPlatformWorkout).toHaveBeenCalledTimes(4);
      expect((await getLedgerItem(id))?.status).toBe('synced');
    });

    it('confirm a first upload too, although its workout is there already', async () => {
      fetchRemoteWorkoutsForMatch.mockResolvedValue([]);
      uploadPlatformWorkout.mockResolvedValueOnce({ queued: true });
      await runHealthSyncPass();

      fetchRemoteWorkoutsForMatch.mockResolvedValue([remote]);
      expect(await runHealthSyncPass()).toMatchObject({ workoutsPending: 1, workoutsSynced: 0 });
      later(6);
      expect(await runHealthSyncPass()).toMatchObject({ workoutsSynced: 1 });
      expect(uploadPlatformWorkout).toHaveBeenCalledTimes(2);
      later(31);
      await runHealthSyncPass();
      expect(uploadPlatformWorkout).toHaveBeenCalledTimes(2);
    });

    it('confirm a first upload whose answer got lost', async () => {
      fetchRemoteWorkoutsForMatch.mockResolvedValue([]);
      uploadPlatformWorkout.mockRejectedValueOnce(new Error('timeout'));
      await runHealthSyncPass();
      fetchRemoteWorkoutsForMatch.mockResolvedValue([remote]);
      expect(await runHealthSyncPass()).toMatchObject({ workoutsSynced: 1 });
      expect(uploadPlatformWorkout).toHaveBeenCalledTimes(2);
    });

    it('settle a queued upload when another source has the workout', async () => {
      fetchRemoteWorkoutsForMatch.mockResolvedValue([]);
      uploadPlatformWorkout.mockResolvedValueOnce({ queued: true });
      await runHealthSyncPass();
      fetchRemoteWorkoutsForMatch.mockResolvedValue([{ ...remote, externalId: 'garmin-1' }]);
      expect(await runHealthSyncPass()).toMatchObject({ workoutsSynced: 1 });
      expect(uploadPlatformWorkout).toHaveBeenCalledTimes(1);
    });

    it('settle a stored first upload whose confirmations keep failing', async () => {
      fetchRemoteWorkoutsForMatch.mockResolvedValue([]);
      uploadPlatformWorkout.mockResolvedValueOnce({ queued: true });
      await runHealthSyncPass();
      fetchRemoteWorkoutsForMatch.mockResolvedValue([remote]);
      uploadPlatformWorkout.mockRejectedValue(new Error('timeout'));
      for (let round = 0; round < 8; round++) {
        later(31);
        await runHealthSyncPass();
      }
      expect(uploadPlatformWorkout).toHaveBeenCalledTimes(6);
      expect(await getLedgerItem(id)).toMatchObject({
        status: 'synced',
        remoteWorkoutId: remote.id,
      });
    });

    it('wait after the app was closed during an upload, and stop after a few', async () => {
      fetchRemoteWorkoutsForMatch.mockResolvedValue([]);
      // Never settles, like an upload of an app that is gone.
      const killed = async () => {
        const item = await getLedgerItem(id);
        await saveLedgerItem({ ...item!, status: 'syncing' });
      };
      uploadPlatformWorkout.mockRejectedValue(new Error('closed'));
      await runHealthSyncPass();
      await killed();
      expect(await runHealthSyncPass()).toMatchObject({ workoutsPending: 1 });
      expect(uploadPlatformWorkout).toHaveBeenCalledTimes(1);
      for (let round = 0; round < 8; round++) {
        later(31);
        await runHealthSyncPass();
        if (round < 4) await killed();
      }
      expect(uploadPlatformWorkout).toHaveBeenCalledTimes(5);
      expect((await getLedgerItem(id))?.status).toBe('failed');
    });

    it('upload again only what the server does not have', async () => {
      uploadPlatformWorkout.mockResolvedValueOnce(queued);
      await runHealthSyncPass({ fullResync: true });

      uploadPlatformWorkout.mockResolvedValueOnce({ queued: true, confirmed: 'queued' });
      later(31);
      expect(await runHealthSyncPass()).toMatchObject({ workoutsPending: 1 });
      expect(uploadPlatformWorkout).toHaveBeenCalledTimes(2);

      uploadPlatformWorkout
        .mockResolvedValueOnce({ queued: true, confirmed: 'unknown' })
        .mockResolvedValueOnce(queued);
      later(61);
      expect(await runHealthSyncPass()).toMatchObject({ workoutsPending: 1 });
      expect(uploadPlatformWorkout).toHaveBeenCalledTimes(4);
      expect(uploadPlatformWorkout).toHaveBeenLastCalledWith(session, { refreshExisting: true });
    });

    describe('and the workout is older than the read window', () => {
      const old = { ...session, startedAt: isoDaysAgo(LOOKBACK_DAYS + 3) };
      const readOld = async (window: ReadWindowArg) =>
        typeof window === 'object' && (window.lookbackDays ?? 0) > LOOKBACK_DAYS ? [old] : [];

      beforeEach(async () => {
        uploadPlatformWorkout.mockResolvedValueOnce(queued);
        readPlatformWorkouts.mockResolvedValue([old]);
        await runHealthSyncPass({ fullResync: true });
        readPlatformWorkouts.mockReset();
        readPlatformWorkouts.mockImplementation(readOld);
      });

      it('confirm it all the same, with one longer read when it is due', async () => {
        await runHealthSyncPass();
        expect(readPlatformWorkouts).toHaveBeenCalledTimes(1);
        later(31);
        expect(await runHealthSyncPass()).toMatchObject({ workoutsSynced: 1 });
        expect((await getLedgerItem(id))?.status).toBe('synced');
        readPlatformWorkouts.mockClear();
        await runHealthSyncPass();
        expect(readPlatformWorkouts).toHaveBeenCalledTimes(1);
      });

      it('try again after a failed confirmation', async () => {
        uploadPlatformWorkout.mockRejectedValueOnce(new Error('timeout'));
        later(31);
        await runHealthSyncPass();
        expect((await getLedgerItem(id))?.status).toBe('failed');
        later(31);
        expect(await runHealthSyncPass()).toMatchObject({ workoutsSynced: 1 });
      });

      it('settle a first upload when only the server still has it', async () => {
        const item = (await getLedgerItem(id))!;
        await saveLedgerItem({ ...item, remoteWorkoutId: undefined });
        readPlatformWorkouts.mockImplementation(async () => []);
        later(31);
        expect(await runHealthSyncPass()).toMatchObject({ workoutsSynced: 1 });
        expect((await getLedgerItem(id))?.status).toBe('synced');
      });

      it('do not take the older copy for the refresh on a retry', async () => {
        readPlatformWorkouts.mockImplementation(async () => []);
        await expect(retryLedgerItem(id)).rejects.toThrow('Workout no longer on device');
        expect(await getLedgerItem(id)).toMatchObject({ status: 'failed', refreshPending: true });
      });

      it('give up when the phone and the server no longer have it', async () => {
        fetchRemoteWorkoutsForMatch.mockResolvedValue([]);
        readPlatformWorkouts.mockImplementation(async () => []);
        for (let round = 0; round < 6; round++) {
          later(31);
          await runHealthSyncPass();
        }
        expect(await getLedgerItem(id)).toMatchObject({
          status: 'failed',
          abandoned: true,
          lastError: 'Workout no longer on device',
        });
        readPlatformWorkouts.mockClear();
        await runHealthSyncPass();
        expect(readPlatformWorkouts).toHaveBeenCalledTimes(1);
      });
    });

    it('make the next pass read as far back as the refreshed workout', async () => {
      const startedAt = isoDaysAgo(6);
      readPlatformWorkouts.mockResolvedValue([{ ...session, startedAt }]);
      uploadPlatformWorkout.mockResolvedValueOnce(queued);
      await setWatermark('workout', new Date().toISOString(), 'healthkit');
      await syncWorkoutByPlatformSessionId(session.platformSessionId, { force: true });
      expect((await getWatermark('workout', 'healthkit'))?.lastReadThrough).toBe(startedAt);
    });
  });

  it('are left alone when they came from another source', async () => {
    fetchRemoteWorkoutsForMatch.mockResolvedValue([{ ...remote, externalId: 'garmin-1' }]);
    await runHealthSyncPass({ fullResync: true });
    expect(uploadPlatformWorkout).not.toHaveBeenCalled();
  });
});

describe('a retry that ends after sign-out', () => {
  it('writes nothing for the next account', async () => {
    _resetSyncLedgerForTests();
    const date = ymdDaysAgo(3);
    const id = wellnessLedgerId(date);
    await saveLedgerItem(
      seedNeedsSync('wellness', {
        id,
        kind: 'wellness',
        platform: 'healthkit',
        title: date,
        localDate: date,
      }),
    );
    let finishRead!: (samples: unknown[]) => void;
    readPlatformWellness.mockReturnValue(new Promise((resolve) => (finishRead = resolve)));
    const retry = retryLedgerItem(id).catch(() => undefined);
    await vi.waitFor(() => expect(readPlatformWellness).toHaveBeenCalled());

    bumpHealthSyncGeneration();
    await AsyncStorage.clear();
    _resetSyncLedgerForTests();
    finishRead([]);
    await retry;
    expect(await getLedgerItem(id)).toBeUndefined();
  });
});
