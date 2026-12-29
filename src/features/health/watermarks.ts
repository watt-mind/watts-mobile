import AsyncStorage from '@react-native-async-storage/async-storage';

import { lookbackStartDate } from './mapToWellnessPayload';
import type { HealthPlatform, HealthReadWindow, SyncLedgerKind, SyncWatermark } from './types';
import { LOOKBACK_DAYS, WATERMARK_OVERLAP_MS } from './types';

const STORAGE_KEY = 'watts.health.watermarks.v1';

type HealthMark = SyncWatermark & { changed?: boolean; reconciledAt?: number };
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

// Observer events give a type but no dates. Keep a trailing change across restarts
// so frequent heart rate samples need at most one wider read per six hours.
export async function noteHealthKitChange(kind: SyncLedgerKind) {
  const mark = await getWatermark(kind, 'healthkit');
  if (!mark || mark.changed) return;
  mark.changed = true;
  await persist();
}

// The daily fallback also covers foreground reads before Health Connect delivers its token.
export async function reconcileHealthWindow(kind: SyncLedgerKind, source: HealthPlatform) {
  const mark = await getWatermark(kind, source);
  if (!mark) return;
  const now = Date.now();
  const elapsed = now - (mark.reconciledAt ?? 0);
  if (elapsed >= 0 && elapsed < (mark.changed ? WATERMARK_OVERLAP_MS : 24 * 60 * 60 * 1000)) return;
  mark.changed = false;
  mark.reconciledAt = now;
  await setWatermark(kind, lookbackStartDate(LOOKBACK_DAYS).toISOString(), source);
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
 * Full lookback when no watermark / fullResync; otherwise watermark − overlap.
 */
export async function resolveReadWindow(
  kind: SyncLedgerKind,
  options: { fullResync?: boolean; lookbackDays?: number } = {},
): Promise<HealthReadWindow> {
  const lookbackDays = options.lookbackDays ?? LOOKBACK_DAYS;
  if (options.fullResync) {
    return { lookbackDays };
  }
  const source = currentPlatform();
  if (!source) return { lookbackDays };

  await reconcileHealthWindow(kind, source);
  const mark = await getWatermark(kind, source);
  if (!mark?.lastReadThrough) {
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
