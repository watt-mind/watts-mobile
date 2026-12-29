import AsyncStorage from '@react-native-async-storage/async-storage';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ScheduledWatchWorkout, WatchAuthorization, WatchWorkout } from '../types';

const { onWatch, native, fetchWatchWorkouts } = vi.hoisted(() => {
  const onWatch = new Map<string, ScheduledWatchWorkout>();
  return {
    onWatch,
    fetchWatchWorkouts: vi.fn<(start: string, end: string) => Promise<WatchWorkout[]>>(),
    native: {
      isSupported: vi.fn(() => true),
      maxScheduledWorkouts: vi.fn(() => 15),
      getAuthorization: vi.fn(async (): Promise<WatchAuthorization> => 'authorized'),
      requestAuthorization: vi.fn(async (): Promise<WatchAuthorization> => 'authorized'),
      getScheduled: vi.fn(async () => [...onWatch.values()]),
      schedule: vi.fn(async ({ id, date }: WatchWorkout) => {
        onWatch.set(id, { id, date, complete: false });
      }),
      remove: vi.fn(async (id: string) => {
        onWatch.delete(id);
      }),
      removeAll: vi.fn(async () => onWatch.clear()),
    },
  };
});

vi.mock('@react-native-async-storage/async-storage', () => {
  const values = new Map<string, string>();
  return {
    default: {
      getItem: vi.fn(async (key: string) => values.get(key) ?? null),
      setItem: vi.fn(async (key: string, value: string) => void values.set(key, value)),
      clear: vi.fn(async () => values.clear()),
    },
  };
});
vi.mock('@/src/features/watch/native', () => ({ watchWorkouts: () => native }));
vi.mock('../api', () => ({ fetchWatchWorkouts }));

import {
  _resetWatchSyncForTests,
  bindWatchCalendar,
  disableWatchWorkouts,
  enableWatchWorkouts,
  getWatchSyncState,
  syncWatchWorkouts,
} from '../watchSync';

const workout = (id: string, date: string, revision = 'r1') =>
  ({ id, date, revision, title: id }) as WatchWorkout;

const sent = () => native.schedule.mock.calls.map(([{ id }]) => id);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 5, 1, 9) });
  vi.clearAllMocks();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  onWatch.clear();
  await AsyncStorage.clear();
  _resetWatchSyncForTests();
  fetchWatchWorkouts.mockResolvedValue([]);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('planned workouts on Apple Watch', () => {
  it('does nothing until the athlete switches it on', async () => {
    await syncWatchWorkouts();
    expect(native.getAuthorization).not.toHaveBeenCalled();
    expect(fetchWatchWorkouts).not.toHaveBeenCalled();
    expect(getWatchSyncState()).toMatchObject({ ready: true, enabled: false });
  });

  it('keeps completed sessions through the athlete’s day while travelling', async () => {
    vi.setSystemTime(new Date('2027-03-15T02:00:00Z'));
    const unbind = bindWatchCalendar('America/New_York');
    try {
      onWatch.set('a', { id: 'a', date: '2027-03-14', complete: true });
      await enableWatchWorkouts();
      expect(fetchWatchWorkouts).toHaveBeenCalledWith('2027-03-14', '2027-03-20');
      expect(onWatch.has('a')).toBe(true);
    } finally {
      unbind();
    }
  });

  it('sends the coming week and remembers the choice', async () => {
    fetchWatchWorkouts.mockResolvedValue([workout('a', '2026-06-01'), workout('b', '2026-06-07')]);
    await enableWatchWorkouts();
    expect(fetchWatchWorkouts).toHaveBeenCalledWith('2026-06-01', '2026-06-07');
    expect(sent()).toEqual(['a', 'b']);
    expect(getWatchSyncState()).toMatchObject({ enabled: true, status: 'synced', count: 2 });

    _resetWatchSyncForTests();
    await syncWatchWorkouts();
    expect(getWatchSyncState()).toMatchObject({ enabled: true, status: 'synced', count: 2 });
    expect(sent()).toEqual(['a', 'b']);
  });

  it('sends only what changed, and removes what is no longer planned', async () => {
    const same = workout('same', '2026-06-02');
    fetchWatchWorkouts.mockResolvedValue([
      same,
      workout('edited', '2026-06-02'),
      workout('moved', '2026-06-03'),
      workout('deleted', '2026-06-04'),
    ]);
    await enableWatchWorkouts();
    native.schedule.mockClear();

    fetchWatchWorkouts.mockResolvedValue([
      same,
      workout('edited', '2026-06-02', 'r2'),
      workout('moved', '2026-06-05'),
    ]);
    await syncWatchWorkouts();
    expect(sent()).toEqual(['edited', 'moved']);
    expect(native.remove.mock.calls).toEqual([['deleted']]);
  });

  it('sends a workout again that is missing on the watch', async () => {
    fetchWatchWorkouts.mockResolvedValue([workout('a', '2026-06-01')]);
    await enableWatchWorkouts();
    onWatch.clear();
    await syncWatchWorkouts();
    expect(sent()).toEqual(['a', 'a']);
  });

  it('leaves a workout alone that was finished on the watch today', async () => {
    fetchWatchWorkouts.mockResolvedValue([workout('done', '2026-06-01', 'r2')]);
    onWatch.set('done', { id: 'done', date: '2026-06-01', complete: true });
    onWatch.set('old', { id: 'old', date: '2026-05-30', complete: true });
    await enableWatchWorkouts();
    expect(sent()).toEqual([]);
    expect([...onWatch.keys()]).toEqual(['done']);
    expect(getWatchSyncState().count).toBe(0);
  });

  it('keeps to the number of workouts the system allows, soonest first', async () => {
    native.maxScheduledWorkouts.mockReturnValueOnce(2);
    onWatch.set('done', { id: 'done', date: '2026-06-01', complete: true });
    fetchWatchWorkouts.mockResolvedValue([workout('a', '2026-06-01'), workout('b', '2026-06-02')]);
    await enableWatchWorkouts();
    expect(sent()).toEqual(['a']);
  });

  it('stays off when the athlete says no', async () => {
    native.requestAuthorization.mockResolvedValueOnce('denied');
    await enableWatchWorkouts();
    expect(getWatchSyncState()).toMatchObject({ enabled: false, status: 'denied' });
    expect(fetchWatchWorkouts).not.toHaveBeenCalled();
  });

  it('says when permission was taken away later', async () => {
    await enableWatchWorkouts();
    native.getAuthorization.mockResolvedValueOnce('denied');
    await syncWatchWorkouts();
    expect(getWatchSyncState()).toMatchObject({ enabled: true, status: 'denied' });
  });

  it('keeps the watch as it is when the plan can’t be loaded', async () => {
    fetchWatchWorkouts.mockResolvedValue([workout('a', '2026-06-01')]);
    await enableWatchWorkouts();
    fetchWatchWorkouts.mockRejectedValueOnce(new Error('offline'));
    await syncWatchWorkouts();
    expect(getWatchSyncState().status).toBe('failed');
    expect([...onWatch.keys()]).toEqual(['a']);
  });

  it('sends the other workouts when one fails, and tries that one again', async () => {
    fetchWatchWorkouts.mockResolvedValue([workout('a', '2026-06-01'), workout('b', '2026-06-02')]);
    native.schedule.mockRejectedValueOnce(new Error('invalid'));
    await enableWatchWorkouts();
    expect([...onWatch.keys()]).toEqual(['b']);
    expect(getWatchSyncState().status).toBe('failed');
    await syncWatchWorkouts();
    expect(sent()).toEqual(['a', 'b', 'a']);
    expect(getWatchSyncState()).toMatchObject({ status: 'synced', count: 2 });
  });

  it('switches off when the permission was reset, so that switching on asks again', async () => {
    await enableWatchWorkouts();
    native.getAuthorization.mockResolvedValueOnce('notDetermined');
    await syncWatchWorkouts();
    expect(getWatchSyncState()).toMatchObject({ enabled: false, status: 'idle' });
  });

  it('empties the watch even when the choice can’t be stored', async () => {
    fetchWatchWorkouts.mockResolvedValue([workout('a', '2026-06-01')]);
    await enableWatchWorkouts();
    vi.mocked(AsyncStorage.setItem).mockRejectedValueOnce(new Error('disk full'));
    await expect(disableWatchWorkouts()).rejects.toThrow('disk full');
    expect([...onWatch.keys()]).toEqual([]);
  });

  it('syncs once more when the plan changes during a sync', async () => {
    await enableWatchWorkouts();
    fetchWatchWorkouts.mockClear();
    await Promise.all([syncWatchWorkouts(), syncWatchWorkouts(), syncWatchWorkouts()]);
    expect(fetchWatchWorkouts).toHaveBeenCalledTimes(2);
  });

  it('leaves nothing on the watch when a sync runs during sign-out', async () => {
    await enableWatchWorkouts();
    let answer = (_: WatchWorkout[]) => {};
    fetchWatchWorkouts.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const loading = syncWatchWorkouts();
    await vi.waitFor(() => expect(fetchWatchWorkouts).toHaveBeenCalledTimes(2));
    await disableWatchWorkouts();
    answer([workout('a', '2026-06-01')]);
    await loading;
    expect([...onWatch.keys()]).toEqual([]);

    await enableWatchWorkouts();
    fetchWatchWorkouts.mockResolvedValue([workout('b', '2026-06-01'), workout('c', '2026-06-02')]);
    let written = () => {};
    native.schedule.mockImplementationOnce(async ({ id, date }) => {
      await new Promise<void>((resolve) => (written = resolve));
      onWatch.set(id, { id, date, complete: false });
    });
    const writing = syncWatchWorkouts();
    await vi.waitFor(() => expect(sent()).toEqual(['b']));
    const signingOut = disableWatchWorkouts();
    // The app comes to the foreground meanwhile.
    const another = syncWatchWorkouts();
    written();
    await Promise.all([signingOut, writing, another]);
    expect(sent()).toEqual(['b']);
    expect([...onWatch.keys()]).toEqual([]);
    expect(getWatchSyncState()).toMatchObject({ enabled: false, status: 'idle', count: 0 });
  });
});

it('removes a write finishing after the switch timeout', async () => {
  vi.useFakeTimers();
  await enableWatchWorkouts();
  fetchWatchWorkouts.mockResolvedValue([workout('late', '2026-06-01')]);
  native.schedule.mockImplementationOnce(async ({ id, date }) => {
    await new Promise((resolve) => setTimeout(resolve, 11000));
    onWatch.set(id, { id, date, complete: false });
  });
  const writing = syncWatchWorkouts();
  await vi.advanceTimersByTimeAsync(1);
  const disabling = disableWatchWorkouts();
  await vi.advanceTimersByTimeAsync(11000);
  await Promise.all([writing, disabling]);
  expect(onWatch.size).toBe(0);
});
