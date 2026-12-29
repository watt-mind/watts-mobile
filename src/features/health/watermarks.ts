import AsyncStorage from '@react-native-async-storage/async-storage';

import { lookbackStartDate } from './mapToWellnessPayload';
import type { HealthPlatform, HealthReadWindow, SyncLedgerKind, SyncWatermark } from './types';
import { LOOKBACK_DAYS, WATERMARK_OVERLAP_MS } from './types';

const STORAGE_KEY = 'watts.health.watermarks.v1';

type HealthMark = SyncWatermark & { changedAt?: number; reconciledAt?: number };
type WatermarkStore = Partial<Record<`${HealthPlatform}:${SyncLedgerKind}`, HealthMark>>;

let memory: WatermarkStore = {};
let hydrated = false;
let hydrationPromise: Promise<void> | null = null;

/** Lazy Platform read so unit tests can import this module without RN. */
function currentPlatform(): HealthPlatform | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { Platform } = require('react-native') as typeof import('react-native');
    if (Platform.OS === 'ios') return 'healthkit';
    if (Platform.OS === 'android') return 'health_connect';
  } catch {
    // node / vitest
  }
  return null;
}

function key(source: HealthPlatform, kind: SyncLedgerKind): `${HealthPlatform}:${SyncLedgerKind}` {
  return `${source}:${kind}`;
}

async function ensureHydrated(): Promise<void> {
  if (hydrated) return;
  if (!hydrationPromise) {
    hydrationPromise = (async () => {
      try {
        const raw = await AsyncStorage.getItem(STORAGE_KEY);
        if (raw) {
          memory = JSON.parse(raw) as WatermarkStore;
        }
      } catch {
        memory = {};
      }
      hydrated = true;
    })().finally(() => {
      hydrationPromise = null;
    });
  }
  return hydrationPromise;
}

async function persist(): Promise<void> {
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(memory));
}

export async function getWatermark(
  kind: SyncLedgerKind,
  source: HealthPlatform = currentPlatform() ?? 'healthkit',
): Promise<HealthMark | undefined> {
  await ensureHydrated();
  return memory[key(source, kind)];
}

export async function setWatermark(
  kind: SyncLedgerKind,
  lastReadThrough: string,
  source: HealthPlatform = currentPlatform() ?? 'healthkit',
): Promise<void> {
  await ensureHydrated();
  const previous = memory[key(source, kind)];
  memory[key(source, kind)] = { ...previous, source, kind, lastReadThrough };
  await persist();
}

const rewinds: Partial<Record<keyof WatermarkStore, number>> = {};

/** Changes when older data arrives. A read that began before then may have missed it. */
export function getRewindCount(kind: SyncLedgerKind, source: HealthPlatform): number {
  return rewinds[key(source, kind)] ?? 0;
}

/** Make the next pass read from `to` on, when data arrived for days that were read before. */
export async function rewindWatermark(
  kind: SyncLedgerKind,
  to: Date,
  source: HealthPlatform = currentPlatform() ?? 'healthkit',
): Promise<void> {
  rewinds[key(source, kind)] = getRewindCount(kind, source) + 1;
  const mark = await getWatermark(kind, source);
  if (!mark) return;
  const covered = new Date(mark.lastReadThrough).getTime() - WATERMARK_OVERLAP_MS;
  if (to.getTime() < covered) await setWatermark(kind, to.toISOString(), source);
}

/** Only while the app is open: woken in the background it gets too few seconds for a wide read. */
function isInForeground(): boolean {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { AppState } = require('react-native') as typeof import('react-native');
    return AppState.currentState === 'active';
  } catch {
    // node / vitest
    return true;
  }
}

// Observer events give a type but no dates, so the next wide read has to find what is new.
export async function noteHealthKitChange(kind: SyncLedgerKind) {
  const mark = await getWatermark(kind, 'healthkit');
  if (!mark) return;
  mark.changedAt = Date.now();
  await persist();
}

/**
 * Whether to read the whole lookback again, for data that arrived days late: when asked by hand,
 * once a day, and after a change at most every six hours, as heart rate samples arrive all the time.
 */
export async function isWideReadDue(
  kind: SyncLedgerKind,
  source: HealthPlatform,
  { force = false, foreground = isInForeground() } = {},
): Promise<boolean> {
  const mark = await getWatermark(kind, source);
  if (force || !mark?.lastReadThrough) return true;
  if (!foreground) return false;
  const elapsed = Date.now() - (mark.reconciledAt ?? 0);
  return elapsed < 0 || elapsed >= (mark.changedAt ? WATERMARK_OVERLAP_MS : 24 * 60 * 60 * 1000);
}

/** Call it after everything that a wide read found was sent. An interrupted one is repeated. */
export async function markWideRead(
  kind: SyncLedgerKind,
  source: HealthPlatform,
  startedAt: number,
): Promise<void> {
  const mark = await getWatermark(kind, source);
  if (!mark) return;
  mark.reconciledAt = startedAt;
  if (mark.changedAt && mark.changedAt <= startedAt) delete mark.changedAt;
  await persist();
}

export async function clearWatermarks(): Promise<void> {
  // A read still running would put the old values back.
  await hydrationPromise;
  memory = {};
  hydrated = true;
  await AsyncStorage.removeItem(STORAGE_KEY);
}

/**
 * Resolve the read window for a sync pass.
 * Full lookback (no `from`) when no watermark / fullResync / a wide read is due; otherwise
 * watermark − overlap.
 */
export async function resolveReadWindow(
  kind: SyncLedgerKind,
  options: { force?: boolean; fullResync?: boolean; lookbackDays?: number } = {},
): Promise<HealthReadWindow> {
  const lookbackDays = options.lookbackDays ?? LOOKBACK_DAYS;
  if (options.fullResync) {
    return { lookbackDays };
  }
  const source = currentPlatform();
  if (!source) return { lookbackDays };

  const mark = await getWatermark(kind, source);
  if (!mark?.lastReadThrough || (await isWideReadDue(kind, source, { force: options.force }))) {
    return { lookbackDays };
  }

  const watermarkMs = new Date(mark.lastReadThrough).getTime();
  if (!Number.isFinite(watermarkMs)) {
    return { lookbackDays };
  }

  let from = new Date(watermarkMs - WATERMARK_OVERLAP_MS);
  if (kind === 'wellness') {
    const previousDay = new Date();
    previousDay.setDate(previousDay.getDate() - 1);
    previousDay.setHours(0, 0, 0, 0);
    if (previousDay.getTime() < from.getTime()) from = previousDay;
  }
  const lookbackStart = lookbackStartDate(lookbackDays);
  // Never read earlier than the configured lookback cap.
  return { from: from.getTime() < lookbackStart.getTime() ? lookbackStart : from, lookbackDays };
}

/** Test helper */
export function _resetWatermarksForTests(): void {
  memory = {};
  hydrated = false;
  hydrationPromise = null;
}
