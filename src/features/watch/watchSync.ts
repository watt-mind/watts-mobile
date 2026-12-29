import AsyncStorage from '@react-native-async-storage/async-storage';

import { watchWorkouts } from '@/src/features/watch/native';
import { instantDateKey, shiftYmd } from '@/src/lib/date';
import { settleWithin } from '@/src/lib/settleWithin';

import { fetchWatchWorkouts } from './api';
import type { WatchWorkout, WatchWorkoutsNativeModule } from './types';

const STORAGE_KEY = 'watts.watch.v1';

/** The Workout app shows scheduled workouts up to seven days ahead. */
const DAYS_AHEAD = 6;

const WRITING_LIMIT_MS = 10_000;

type Stored = {
  enabled: boolean;
  /** Revision of each workout that is on the watch, by planned workout id. */
  revisions: Record<string, string>;
};

export type WatchSyncState = {
  /** False until the stored choice is read. */
  ready: boolean;
  enabled: boolean;
  status: 'idle' | 'syncing' | 'synced' | 'denied' | 'failed';
  /** Workouts to do that are on the watch, after a sync. */
  count: number;
};

const INITIAL: WatchSyncState = { ready: false, enabled: false, status: 'idle', count: 0 };

let state: WatchSyncState = INITIAL;
let stored: Stored | null = null;
/** Raised when the choice or the account changes: a sync that started before then stops. */
let generation = 0;
let inFlight: Promise<void> | null = null;
let again = false;
/** The part of a sync that changes the watch. */
let writing: Promise<unknown> = Promise.resolve();
const listeners = new Set<() => void>();

function setState(change: Partial<WatchSyncState>): void {
  state = { ...state, ...change };
  for (const listener of listeners) listener();
}

export function getWatchSyncState(): WatchSyncState {
  return state;
}

export function subscribeWatchSync(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

async function load(): Promise<Stored> {
  if (stored) return stored;
  let read: Partial<Stored> | null = null;
  try {
    read = JSON.parse((await AsyncStorage.getItem(STORAGE_KEY)) ?? 'null') as Partial<Stored>;
  } catch {
    // Unreadable: the athlete can switch it on again.
  }
  // A change made while this was reading wins.
  stored ??= { enabled: read?.enabled === true, revisions: read?.revisions ?? {} };
  setState({ ready: true, enabled: stored.enabled });
  return stored;
}

async function save(next: Stored): Promise<void> {
  stored = next;
  setState({ ready: true, enabled: next.enabled });
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));
}

let athleteZone: string | null = null;

/** Share the runner's calendar with syncs started from edits and the watch settings. */
export function bindWatchCalendar(timeZone: string | null) {
  athleteZone = timeZone;
  return () => {
    athleteZone = null;
  };
}

/** Makes the workouts on the watch match the plan. Returns how many are there to do. */
async function reconcile(
  native: WatchWorkoutsNativeModule,
  planned: WatchWorkout[],
  today: string,
  isCurrent: () => boolean,
): Promise<number> {
  const scheduled = await native.getScheduled();
  if (!isCurrent()) return 0;

  // A workout finished on the watch keeps its check mark there until the day is over.
  const finished = new Set(
    scheduled.filter((item) => item.complete && item.date >= today).map((item) => item.id),
  );
  const wanted = planned
    .filter((workout) => !finished.has(workout.id))
    .slice(0, Math.max(0, native.maxScheduledWorkouts() - finished.size));
  const wantedIds = new Set(wanted.map((workout) => workout.id));

  // First, because the number of scheduled workouts is limited.
  for (const { id } of scheduled) {
    if (finished.has(id) || wantedIds.has(id)) continue;
    await native.remove(id);
    if (!isCurrent()) return 0;
  }

  const known = (await load()).revisions;
  const revisions: Record<string, string> = {};
  const dates = new Map(scheduled.map((item) => [item.id, item.date]));
  let failure: unknown = null;
  for (const workout of wanted) {
    const unchanged =
      dates.get(workout.id) === workout.date && known[workout.id] === workout.revision;
    try {
      if (!unchanged) {
        await native.schedule(workout);
        // A native write can finish after the switch's bounded cleanup wait.
        if (!isCurrent() && !stored?.enabled) {
          await native.remove(workout.id);
          return 0;
        }
      }
      revisions[workout.id] = workout.revision;
    } catch (error) {
      // The others still go to the watch, and the next sync tries this one again.
      failure = error;
    }
    if (!isCurrent()) return 0;
  }
  await save({ enabled: true, revisions });
  if (failure) throw failure;
  return wanted.length;
}

async function runSync(): Promise<void> {
  const native = watchWorkouts();
  if (!native || !(await load()).enabled) return;

  const started = generation;
  const isCurrent = () => started === generation;
  setState({ status: 'syncing' });
  try {
    const authorization = await native.getAuthorization();
    if (!isCurrent()) return;
    if (authorization === 'notDetermined') {
      // Permissions were reset on the phone. Switching it on again asks for them.
      await save({ enabled: false, revisions: {} });
      setState({ status: 'idle', count: 0 });
      return;
    }
    if (authorization !== 'authorized') {
      setState({ status: 'denied', count: 0 });
      return;
    }
    const today = instantDateKey(new Date(), athleteZone)!;
    const planned = await fetchWatchWorkouts(today, shiftYmd(today, DAYS_AHEAD));
    if (!isCurrent()) return;
    const written = reconcile(native, planned, today, isCurrent);
    writing = written;
    const count = await written;
    if (isCurrent()) setState({ status: 'synced', count });
  } catch (error) {
    console.warn('[Watch] Sync failed', error instanceof Error ? error.message : 'error');
    if (isCurrent()) setState({ status: 'failed' });
  }
}

/** Never rejects; the outcome is in the state. A call during a sync runs one more after it. */
export function syncWatchWorkouts(): Promise<void> {
  if (inFlight) {
    again = true;
    return inFlight;
  }
  inFlight = (async () => {
    do {
      again = false;
      await runSync();
    } while (again);
  })().finally(() => {
    inFlight = null;
  });
  return inFlight;
}

/** Asks for permission the first time. Stays off when the athlete says no. */
export async function enableWatchWorkouts(): Promise<void> {
  const native = watchWorkouts();
  if (!native) return;
  await load();
  if ((await native.requestAuthorization()) !== 'authorized') {
    setState({ status: 'denied', count: 0 });
    return;
  }
  generation += 1;
  await save({ enabled: true, revisions: {} });
  await syncWatchWorkouts();
}

/** Switches off and takes everything off the watch. Also for sign-out and account changes. */
export async function disableWatchWorkouts(): Promise<void> {
  generation += 1;
  again = false;
  // At once: a sync that starts while this waits has to find it off.
  const saved = save({ enabled: false, revisions: {} });
  setState({ status: 'idle', count: 0 });
  await Promise.allSettled([saved, settleWithin(Promise.allSettled([writing]), WRITING_LIMIT_MS)]);
  await watchWorkouts()?.removeAll();
  await saved;
}

/** Test helper */
export function _resetWatchSyncForTests(): void {
  state = INITIAL;
  stored = null;
  inFlight = null;
  again = false;
  writing = Promise.resolve();
  generation += 1;
  listeners.clear();
}
