import AsyncStorage from '@react-native-async-storage/async-storage';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({ Platform: { OS: 'android' } }));

vi.mock('expo-background-task', () => ({}));
vi.mock('expo-task-manager', () => ({ isAvailableAsync: async () => false }));

const getChanges = vi.fn();
vi.mock('react-native-health-connect', () => ({
  SdkAvailabilityStatus: { SDK_AVAILABLE: 3 },
  getSdkStatus: async () => 3,
  initialize: async () => true,
  getGrantedPermissions: async () => [{ accessType: 'read', recordType: 'ExerciseSession' }],
  getChanges: (...args: unknown[]) => getChanges(...args),
}));

import {
  drainHealthConnectChanges,
  registerHealthSyncBackgroundTask,
  unregisterHealthSyncBackgroundTask,
} from '../backgroundTask';
import { _resetWatermarksForTests, getWatermark, setWatermark } from '../watermarks';

const MARK = '2026-07-20T12:00:00.000Z';
const readThrough = async (kind: 'workout' | 'wellness') =>
  (await getWatermark(kind, 'health_connect'))?.lastReadThrough;

describe('Health Connect changes that arrive late', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    await AsyncStorage.clear();
    _resetWatermarksForTests();
    await setWatermark('workout', MARK, 'health_connect');
    await setWatermark('wellness', MARK, 'health_connect');
  });

  it('reads every page and goes back to the oldest workout', async () => {
    const change = (startTime: string) => ({
      record: { recordType: 'ExerciseSession', startTime },
    });
    getChanges
      .mockResolvedValueOnce({
        upsertionChanges: [change('2026-07-19T08:00:00.000Z')],
        nextChangesToken: 't2',
        hasMore: true,
      })
      .mockResolvedValueOnce({
        upsertionChanges: [change('2026-07-17T08:00:00.000Z')],
        nextChangesToken: 't3',
        hasMore: false,
      });
    expect(await drainHealthConnectChanges()).toBe(true);
    expect(getChanges.mock.calls[1]?.[0]).toMatchObject({ changesToken: 't2' });
    expect(await readThrough('workout')).toBe('2026-07-17T08:00:00.000Z');
  });

  it('reads everything again after the token expired', async () => {
    getChanges
      .mockResolvedValueOnce({ upsertionChanges: [], nextChangesToken: 't2', hasMore: false })
      .mockResolvedValueOnce({ changesTokenExpired: true })
      .mockResolvedValueOnce({ upsertionChanges: [], nextChangesToken: 't9', hasMore: false });
    await drainHealthConnectChanges();
    expect(await readThrough('workout')).toBe(MARK);
    expect(await drainHealthConnectChanges()).toBe(true);
    expect(getChanges.mock.calls[2]?.[0]).not.toHaveProperty('changesToken');
    expect(await readThrough('workout')).toBe(new Date(0).toISOString());
    expect(await readThrough('wellness')).toBe(new Date(0).toISOString());
  });
});

describe('switching sync off while the first changes request runs', () => {
  it('leaves no token and no polling behind', async () => {
    vi.useFakeTimers();
    try {
      await AsyncStorage.clear();
      getChanges.mockReset();
      let answer!: (value: unknown) => void;
      getChanges.mockReturnValue(new Promise((resolve) => (answer = resolve)));
      const registering = registerHealthSyncBackgroundTask();
      await vi.waitFor(() => expect(getChanges).toHaveBeenCalled());
      await unregisterHealthSyncBackgroundTask();
      answer({ upsertionChanges: [], nextChangesToken: 't2', hasMore: false });
      await registering;
      expect(await AsyncStorage.getAllKeys()).toEqual([]);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
