import { AppState, Platform } from 'react-native';

import type { SyncDiagnosticScope } from './syncDiagnostics';
import { HEALTHKIT_BACKGROUND_DELIVERY_TYPES } from './syncPermissions';

export const HEALTH_SYNC_TASK = 'COACH_WATTS_HEALTH_SYNC';

const HC_CHANGES_TOKEN_KEY = 'watts.health.hcChangesToken.v1';

let defined = false;
let hkObserverRemovers: { remove: () => boolean }[] = [];
let hkCoalesceTimer: ReturnType<typeof setTimeout> | null = null;
let hcChangesPollTimer: ReturnType<typeof setInterval> | null = null;
/** Registering waits for the system in several places. Switching sync off meanwhile ends it. */
let switchedOff = false;

function logErrorToSentry(err: unknown, context: string): void {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Sentry = require('@sentry/react-native') as typeof import('@sentry/react-native');
    const errorObj =
      err instanceof Error ? err : new Error(typeof err === 'string' ? err : context);
    Sentry.captureException(errorObj, {
      tags: {
        feature: 'health_sync',
        background_task: HEALTH_SYNC_TASK,
      },
      extra: {
        context,
      },
    });
  } catch {
    // Sentry unavailable (e.g. native module missing or unconfigured)
  }
}

/**
 * Record a pass-level / platform-level background failure.
 *
 * These failures belong to the *pass*, not to any one day's data, so they are
 * written to the standalone diagnostic slot instead of today's wellness ledger
 * entry. Attributing them to `wellness:<today>` used to flag a day that had
 * actually synced fine as "Failed" with a Retry button that retried nothing
 * relevant (CW-461). Per-item upload failures are still recorded on their own
 * ledger entry by the orchestrator.
 */
export async function recordBackgroundSyncFailure(
  errorReason: string,
  scope: SyncDiagnosticScope = 'background_task',
): Promise<void> {
  try {
    const { recordSyncDiagnostic } = await import('./syncDiagnostics');
    await recordSyncDiagnostic(scope, errorReason);
  } catch (diagErr) {
    console.warn('[HealthSync] Failed to record background failure diagnostic', diagErr);
  }
}

/**
 * Whether health data can be read right now. Without the app open, Android needs a separate
 * grant, and iOS locks Health data together with the device. Neither is a failure: the next
 * foreground pass reads the same days.
 */
export async function canReadHealthDataNow(): Promise<boolean> {
  if (AppState.currentState === 'active') return true;
  if (Platform.OS === 'ios') {
    const HK = await import('@kingstinct/react-native-healthkit');
    return HK.isProtectedDataAvailable();
  }
  const HC = await import('react-native-health-connect');
  if ((await HC.getSdkStatus()) !== HC.SdkAvailabilityStatus.SDK_AVAILABLE) return false;
  await HC.initialize();
  const granted = await HC.getGrantedPermissions();
  return granted.some((permission) => permission.recordType === 'BackgroundAccessPermission');
}

/**
 * Define the background task once at module load (global scope requirement).
 * Safe no-op when native modules are unavailable (web / Expo Go).
 */
export function defineHealthSyncBackgroundTask(): void {
  if (defined) return;
  defined = true;
  if (Platform.OS === 'web') return;

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const TaskManager = require('expo-task-manager') as typeof import('expo-task-manager');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const BackgroundTask = require('expo-background-task') as typeof import('expo-background-task');

    TaskManager.defineTask(HEALTH_SYNC_TASK, async () => {
      try {
        const { loadHealthSyncPreferences } = await import('./syncPreferences');
        const prefs = await loadHealthSyncPreferences();
        if (!prefs.syncEnabled) {
          return BackgroundTask.BackgroundTaskResult.Success;
        }
        if (!(await canReadHealthDataNow())) {
          return BackgroundTask.BackgroundTaskResult.Success;
        }
        // Drain Health Connect change token when available (Android).
        if (Platform.OS === 'android') {
          await drainHealthConnectChanges();
        }
        const { runHealthSyncPass } = await import('./orchestrator');
        const result = await runHealthSyncPass();
        if (
          result.wellnessFailed > 0 ||
          result.workoutsFailed > 0 ||
          result.wellnessPassError ||
          result.workoutPassError
        ) {
          const errorReason =
            result.reason ??
            (result.wellnessPassError || result.workoutPassError
              ? 'Background sync pass failed (permission or platform read error)'
              : `Background sync failed (${result.wellnessFailed} wellness, ${result.workoutsFailed} workouts)`);

          if (result.wellnessPassError || result.workoutPassError) {
            logErrorToSentry(new Error(errorReason), 'Background health sync pass error');
            await recordBackgroundSyncFailure(errorReason, 'sync_pass');
          }
          return BackgroundTask.BackgroundTaskResult.Failed;
        }
        return BackgroundTask.BackgroundTaskResult.Success;
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Background health sync task exception';
        console.warn('[HealthSync] background task failed', message);
        logErrorToSentry(err, 'Background health sync task exception');
        await recordBackgroundSyncFailure(message, 'background_task');
        return BackgroundTask.BackgroundTaskResult.Failed;
      }
    });
  } catch {
    // Native module missing until rebuild — foreground sync still works.
  }
}

/** Bounds a change token that never reports its last page. */
const HC_MAX_CHANGE_PAGES = 100;

function oldestRecordStart(changes: { record: unknown }[]): Date | null {
  const starts = changes
    .map(({ record }) => {
      const r = record as { startTime?: string; time?: string } | undefined;
      return new Date(r?.startTime ?? r?.time ?? NaN).getTime();
    })
    .filter(Number.isFinite);
  return starts.length ? new Date(starts.reduce((a, b) => Math.min(a, b))) : null;
}

export async function drainHealthConnectChanges(): Promise<boolean> {
  try {
    const AsyncStorage = (await import('@react-native-async-storage/async-storage')).default;
    const HC = await import('react-native-health-connect');
    const status = await HC.getSdkStatus();
    if (status !== HC.SdkAvailabilityStatus.SDK_AVAILABLE) return false;
    await HC.initialize();

    // Ask only for types we actually hold a read grant on — see
    // grantedHealthConnectChangeRecordTypes (CW-479).
    const { grantedHealthConnectChangeRecordTypes } = await import('./syncPermissions');
    const recordTypes = grantedHealthConnectChangeRecordTypes(await HC.getGrantedPermissions());
    if (recordTypes.length === 0) return false;

    const { rewindWatermark } = await import('./watermarks');

    let token = await AsyncStorage.getItem(HC_CHANGES_TOKEN_KEY);
    let changed = false;
    for (let page = 0; page < HC_MAX_CHANGE_PAGES; page++) {
      const result = await HC.getChanges({
        ...(token ? { changesToken: token } : {}),
        recordTypes,
      });
      if (switchedOff) return false;
      if (result.changesTokenExpired) {
        // What changed since the token was issued is unknown: read the whole lookback again.
        await rewindWatermark('wellness', new Date(0), 'health_connect');
        await rewindWatermark('workout', new Date(0), 'health_connect');
        await AsyncStorage.removeItem(HC_CHANGES_TOKEN_KEY);
        if (!token) break;
        token = null;
        changed = true;
        continue;
      }
      const upserts = result.upsertionChanges ?? [];
      // A watch can deliver days later what it recorded. Rewind before the token moves on,
      // or these records are never read.
      const oldest = oldestRecordStart(upserts);
      if (oldest) await rewindWatermark('wellness', oldest, 'health_connect');
      const oldestWorkout = oldestRecordStart(
        upserts.filter(({ record }) => record?.recordType === 'ExerciseSession'),
      );
      if (oldestWorkout) await rewindWatermark('workout', oldestWorkout, 'health_connect');

      changed ||= upserts.length > 0 || (result.deletionChanges?.length ?? 0) > 0;
      if (switchedOff) return false;
      if (result.nextChangesToken) {
        token = result.nextChangesToken;
        await AsyncStorage.setItem(HC_CHANGES_TOKEN_KEY, token);
      }
      if (!result.hasMore) break;
    }
    return changed;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'HC getChanges failed';
    console.warn('[HealthSync] HC getChanges failed', message);
    logErrorToSentry(err, 'Health Connect drain changes error');
    await recordBackgroundSyncFailure(
      `Health Connect changes drain error: ${message}`,
      'health_connect_changes',
    );
    return false;
  }
}

function cancelScheduledHealthKitPass(): void {
  if (hkCoalesceTimer) clearTimeout(hkCoalesceTimer);
  hkCoalesceTimer = null;
}

async function registerHealthKitBackgroundDelivery(): Promise<void> {
  if (Platform.OS !== 'ios') return;
  try {
    const HK = await import('@kingstinct/react-native-healthkit');
    const available = HK.isHealthDataAvailable();
    if (!available) return;

    // Prefer bulk configure when available; fall back per-type enable.
    try {
      await HK.configureBackgroundTypes(
        [...HEALTHKIT_BACKGROUND_DELIVERY_TYPES],
        HK.UpdateFrequency.hourly,
      );
    } catch {
      for (const typeId of HEALTHKIT_BACKGROUND_DELIVERY_TYPES) {
        try {
          await HK.enableBackgroundDelivery(typeId, HK.UpdateFrequency.hourly);
        } catch {
          // type unavailable on this OS — skip
        }
      }
    }
    if (switchedOff) {
      await HK.disableAllBackgroundDelivery();
      await HK.clearBackgroundTypes();
      return;
    }

    // Foreground/observer wake: coalesce into a sync pass.
    for (const remover of hkObserverRemovers) {
      try {
        remover.remove();
      } catch {
        // ignore
      }
    }
    hkObserverRemovers = [];

    const changed = new Set<'wellness' | 'workout'>();
    const schedulePass = () => {
      cancelScheduledHealthKitPass();
      // Woken in the background, iOS gives the app only a few seconds.
      const delayMs = AppState.currentState === 'active' ? 5000 : 1000;
      hkCoalesceTimer = setTimeout(() => {
        hkCoalesceTimer = null;
        void (async () => {
          if (!(await canReadHealthDataNow())) return;
          const { runHealthSyncPass } = await import('./orchestrator');
          const { noteHealthKitChange } = await import('./watermarks');
          for (const kind of changed) await noteHealthKitChange(kind);
          changed.clear();
          await runHealthSyncPass();
        })().catch((err) => logErrorToSentry(err, 'HealthKit change sync error'));
      }, delayMs);
    };

    for (const typeId of HEALTHKIT_BACKGROUND_DELIVERY_TYPES) {
      try {
        const sub = HK.subscribeToChanges(typeId, () => {
          changed.add(typeId === 'HKWorkoutTypeIdentifier' ? 'workout' : 'wellness');
          schedulePass();
        });
        hkObserverRemovers.push(sub);
      } catch {
        // ignore unavailable types
      }
    }
  } catch (err) {
    console.warn(
      '[HealthSync] HK background delivery unavailable — foreground sync still works',
      err instanceof Error ? err.message : 'error',
    );
    logErrorToSentry(err, 'HealthKit background delivery error');
  }
}

async function unregisterHealthKitBackgroundDelivery(): Promise<void> {
  if (Platform.OS !== 'ios') return;
  cancelScheduledHealthKitPass();
  for (const remover of hkObserverRemovers) {
    try {
      remover.remove();
    } catch {
      // ignore
    }
  }
  hkObserverRemovers = [];
  try {
    const HK = await import('@kingstinct/react-native-healthkit');
    await HK.disableAllBackgroundDelivery();
    try {
      await HK.clearBackgroundTypes();
    } catch {
      // optional API
    }
  } catch {
    // ignore
  }
}

async function registerHealthConnectChangePolling(): Promise<void> {
  if (Platform.OS !== 'android') return;
  // Prime the changes token so subsequent BG wakes see a delta.
  await drainHealthConnectChanges();
  if (switchedOff) return;
  if (hcChangesPollTimer) clearInterval(hcChangesPollTimer);
  // Foreground coalesce while app is open (WorkManager / BG task covers background).
  hcChangesPollTimer = setInterval(
    () => {
      void (async () => {
        const { loadHealthSyncPreferences } = await import('./syncPreferences');
        const prefs = await loadHealthSyncPreferences();
        if (!prefs.syncEnabled) return;
        const changed = await drainHealthConnectChanges();
        if (!changed) return;
        const { runHealthSyncPass } = await import('./orchestrator');
        await runHealthSyncPass();
      })();
    },
    15 * 60 * 1000,
  );
}

async function unregisterHealthConnectChangePolling(): Promise<void> {
  if (hcChangesPollTimer) {
    clearInterval(hcChangesPollTimer);
    hcChangesPollTimer = null;
  }
  try {
    const AsyncStorage = (await import('@react-native-async-storage/async-storage')).default;
    await AsyncStorage.removeItem(HC_CHANGES_TOKEN_KEY);
  } catch {
    // ignore
  }
}

export async function registerHealthSyncBackgroundTask(): Promise<void> {
  if (Platform.OS === 'web') return;
  switchedOff = false;
  defineHealthSyncBackgroundTask();
  try {
    const BackgroundTask = await import('expo-background-task');
    const TaskManager = await import('expo-task-manager');
    const available = await TaskManager.isAvailableAsync();
    if (available) {
      const isRegistered = await TaskManager.isTaskRegisteredAsync(HEALTH_SYNC_TASK);
      if (!isRegistered && !switchedOff) {
        await BackgroundTask.registerTaskAsync(HEALTH_SYNC_TASK, {
          minimumInterval: 15, // minutes (OS may batch longer)
        });
      }
    }
  } catch (err) {
    console.warn(
      '[HealthSync] background register failed — degrading to foreground-only',
      err instanceof Error ? err.message : 'error',
    );
    logErrorToSentry(err, 'Background task registration error');
  }

  if (switchedOff) return;
  // Change-driven triggers (best-effort; failures degrade to periodic/foreground).
  try {
    if (Platform.OS === 'ios') {
      await registerHealthKitBackgroundDelivery();
    } else if (Platform.OS === 'android') {
      await registerHealthConnectChangePolling();
    }
  } catch (err) {
    console.warn(
      '[HealthSync] change-driven register failed',
      err instanceof Error ? err.message : 'error',
    );
    logErrorToSentry(err, 'Change-driven background register error');
  }
}

export async function unregisterHealthSyncBackgroundTask(): Promise<void> {
  if (Platform.OS === 'web') return;
  switchedOff = true;
  try {
    await unregisterHealthKitBackgroundDelivery();
    await unregisterHealthConnectChangePolling();
  } catch {
    // ignore
  }
  try {
    const TaskManager = await import('expo-task-manager');
    const available = await TaskManager.isAvailableAsync();
    if (!available) return;
    const isRegistered = await TaskManager.isTaskRegisteredAsync(HEALTH_SYNC_TASK);
    if (isRegistered) {
      const BackgroundTask = await import('expo-background-task');
      await BackgroundTask.unregisterTaskAsync(HEALTH_SYNC_TASK);
    }
  } catch (err) {
    console.warn(
      '[HealthSync] background unregister failed',
      err instanceof Error ? err.message : 'error',
    );
    logErrorToSentry(err, 'Background task unregister error');
  }
}
