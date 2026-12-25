import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({ Platform: { OS: 'android' } }));

const sleep = vi.hoisted(() => ({ records: [] as { startTime: string; endTime: string }[] }));
vi.mock('react-native-health-connect', () => ({
  SdkAvailabilityStatus: { SDK_AVAILABLE: 3 },
  getSdkStatus: async () => 3,
  initialize: async () => true,
  requestPermission: async () => [{ accessType: 'read', recordType: 'SleepSession' }],
  aggregateGroupByPeriod: async () => [],
  readRecords: async (type: string) => ({ records: type === 'SleepSession' ? sleep.records : [] }),
}));

import { readHealthConnectWellness } from '@/src/features/health/readers/healthConnect';

import { fetchHealthPrefill } from '../healthPrefill';

const session = (from: Date, to: Date) => ({
  startTime: from.toISOString(),
  endTime: to.toISOString(),
});

afterEach(() => vi.useRealTimers());

describe('sleep prefill', () => {
  it('counts the same sleep for a day as the automatic sync', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 6, 20, 21, 0) });
    sleep.records = [
      session(new Date(2026, 6, 19, 15, 0), new Date(2026, 6, 19, 15, 30)),
      session(new Date(2026, 6, 19, 23, 0), new Date(2026, 6, 20, 6, 0)),
      session(new Date(2026, 6, 20, 15, 0), new Date(2026, 6, 20, 16, 0)),
    ];
    expect((await fetchHealthPrefill('2026-07-20'))?.sleepHours).toBe('7.5');
    const synced = await readHealthConnectWellness();
    expect(synced.find((day) => day.date === '2026-07-20')?.sleepHours).toBe(7.5);
  });
});
