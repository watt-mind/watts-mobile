import AsyncStorage from '@react-native-async-storage/async-storage';
import { onlineManager } from '@tanstack/react-query';

import { ApiError } from '@/src/api/errors';
import { getAuthSessionGeneration } from '@/src/auth/authSessionGeneration';

import { saveWellnessCheckin } from './api';
import type { WellnessUploadPayload } from './types';

/** Multi-entry queue. `v1` was a single slot and is migrated on first read. */
const QUEUE_KEY = 'watts.offline.wellnessCheckin.v2';
const LEGACY_QUEUE_KEY = 'watts.offline.wellnessCheckin.v1';

export type PendingWellnessCheckin = {
  payload: WellnessUploadPayload;
  queuedAt: number;
};

/** Raised when an account leaves the device: work started before then must not touch the queue. */
let queueEpoch = 0;

/**
 * Identifies whose check-ins are being handled. Take it before any network wait and pass
 * it along, so a request that settles after an account change can't queue or send the
 * previous athlete's data for the next one.
 */
export function wellnessQueueSession(): string {
  return `${queueEpoch}:${getAuthSessionGeneration()}`;
}

/** Every read-modify-write of the stored queue runs alone, or parallel saves lose entries. */
let queueLock: Promise<unknown> = Promise.resolve();
function withQueue<T>(operation: () => Promise<T>): Promise<T> {
  const result = queueLock.then(operation, operation);
  queueLock = result.catch(() => undefined);
  return result;
}

const uploads = new Map<string, Promise<unknown>>();
/**
 * Every save of one day runs alone, from reading what to send until the queue is updated.
 * Two requests at once can arrive in the wrong order, and the older value would stay.
 */
export function withWellnessUpload<T>(
  date: string,
  session: string,
  operation: () => Promise<T>,
): Promise<T> {
  const key = `${session}:${date}`;
  const result = (uploads.get(key) ?? Promise.resolve()).then(operation);
  const settled = result
    .catch(() => undefined)
    .then(() => {
      if (uploads.get(key) === settled) uploads.delete(key);
    });
  uploads.set(key, settled);
  return result;
}

// `Date.now()` alone can collide when two check-ins are queued within the
// same millisecond (e.g. a save arriving while a flush's POST is in flight).
// A monotonic per-process counter as a tiebreaker guarantees each enqueue
// gets a strictly increasing `queuedAt`, so `clearEntryIfUnchanged` below can
// reliably tell "still the entry we flushed" from "a newer one arrived".
let queuedAtSequence = 0;
function nextQueuedAt(): number {
  queuedAtSequence = (queuedAtSequence + 1) % 1000;
  return Date.now() * 1000 + queuedAtSequence;
}

function isPendingEntry(value: unknown): value is PendingWellnessCheckin {
  if (typeof value !== 'object' || value === null) return false;
  const entry = value as PendingWellnessCheckin;
  return typeof entry.payload?.date === 'string' && typeof entry.queuedAt === 'number';
}

function sortByQueuedAt(entries: PendingWellnessCheckin[]): PendingWellnessCheckin[] {
  return [...entries].sort((a, b) => a.queuedAt - b.queuedAt);
}

/**
 * Insert an entry, keeping at most one entry per date: a re-submission for a
 * date is merged into the queued entry for that date (the server-side
 * check-in is per-date anyway). Payloads only hold the fields that were filled
 * in, so replacing the entry would lose the others; the newer value wins.
 */
function upsertByDate(
  entries: PendingWellnessCheckin[],
  entry: PendingWellnessCheckin,
): PendingWellnessCheckin[] {
  const existing = entries.find((item) => item.payload.date === entry.payload.date);
  const [older, newer] =
    existing && existing.queuedAt > entry.queuedAt ? [entry, existing] : [existing, entry];
  const merged = { ...newer, payload: { ...older?.payload, ...newer.payload } };
  const rest = entries.filter((item) => item.payload.date !== entry.payload.date);
  return sortByQueuedAt([...rest, merged]);
}

async function writeQueue(entries: PendingWellnessCheckin[]): Promise<void> {
  if (entries.length === 0) {
    await AsyncStorage.removeItem(QUEUE_KEY);
    return;
  }
  await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(sortByQueuedAt(entries)));
}

/**
 * Read the pre-v2 single-slot entry, if any. Called on every read
 * so an app upgrade can never drop a check-in that was queued by the old build.
 */
async function readLegacyEntry(): Promise<PendingWellnessCheckin | null> {
  let legacy: PendingWellnessCheckin | null = null;
  const raw = await AsyncStorage.getItem(LEGACY_QUEUE_KEY);
  try {
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (isPendingEntry(parsed)) legacy = parsed;
  } catch {
    legacy = null;
  }
  return legacy;
}

async function readQueue(): Promise<PendingWellnessCheckin[]> {
  let entries: PendingWellnessCheckin[] = [];
  const raw = await AsyncStorage.getItem(QUEUE_KEY);
  try {
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) entries = parsed.filter(isPendingEntry);
    }
  } catch {
    entries = [];
  }

  const legacy = await readLegacyEntry();
  if (legacy) {
    entries = upsertByDate(entries, legacy);
    await writeQueue(entries);
    await AsyncStorage.removeItem(LEGACY_QUEUE_KEY);
  }

  return sortByQueuedAt(entries);
}

/** All queued check-ins, oldest first. */
export async function loadPendingWellnessCheckins(): Promise<PendingWellnessCheckin[]> {
  return withQueue(readQueue);
}

/** The oldest queued check-in, or null when the queue is empty. */
export async function loadPendingWellnessCheckin(): Promise<PendingWellnessCheckin | null> {
  const entries = await withQueue(readQueue);
  return entries[0] ?? null;
}

/** Returns false, storing nothing, when `session` is over. */
export async function enqueueWellnessCheckin(
  payload: WellnessUploadPayload,
  session = wellnessQueueSession(),
): Promise<boolean> {
  return withQueue(async () => {
    if (session !== wellnessQueueSession()) return false;
    const entries = await readQueue();
    await writeQueue(upsertByDate(entries, { payload, queuedAt: nextQueuedAt() }));
    return true;
  });
}

/** Drop every queued check-in (used on sign-out / identity transitions). */
export async function clearPendingWellnessCheckin(): Promise<void> {
  queueEpoch += 1;
  await withQueue(async () => {
    await AsyncStorage.removeItem(QUEUE_KEY);
    await AsyncStorage.removeItem(LEGACY_QUEUE_KEY);
  });
}

/**
 * Drop queued values that a later online save for the same date replaced. Otherwise the
 * next flush would write the older value over the newer one.
 */
export async function retireSupersededWellness(
  saved: WellnessUploadPayload,
  savedAt: number,
  session: string,
): Promise<void> {
  await withQueue(async () => {
    if (session !== wellnessQueueSession()) return;
    const entries = await readQueue();
    const queued = entries.find((item) => item.payload.date === saved.date);
    if (!queued || queued.queuedAt > savedAt) return;

    const remaining = Object.fromEntries(
      Object.entries(queued.payload).filter(([field]) => field === 'date' || !(field in saved)),
    ) as WellnessUploadPayload;
    const others = entries.filter((item) => item !== queued);
    const hasValues = Object.keys(remaining).length > 1;
    await writeQueue(hasValues ? [...others, { ...queued, payload: remaining }] : others);
  });
}

/** Position in the queue's own ordering, for {@link retireSupersededWellness}. */
export function wellnessQueueTimestamp(): number {
  return nextQueuedAt();
}

/**
 * Remove one flushed entry, but only if it is still the same entry that was
 * just synced (matched by date + `queuedAt`). If the athlete re-saved that
 * date while the POST was in flight, the newer entry stays queued.
 */
async function clearEntryIfUnchanged(
  entry: PendingWellnessCheckin,
  session: string,
): Promise<void> {
  await withQueue(async () => {
    if (session !== wellnessQueueSession()) return;
    const entries = await readQueue();
    const current = entries.find((item) => item.payload.date === entry.payload.date);
    if (current && current.queuedAt !== entry.queuedAt) return;
    await writeQueue(entries.filter((item) => item.payload.date !== entry.payload.date));
  });
}

export type RefusedWellness = { date: string; fields: WellnessField[] };
export type WellnessField = Exclude<keyof WellnessUploadPayload, 'date'>;

/** Send a check-in and return the values that the server will never accept. */
async function sendAcceptedValues(payload: WellnessUploadPayload): Promise<WellnessField[]> {
  try {
    await saveWellnessCheckin(payload);
    return [];
  } catch (error) {
    if (!(error instanceof ApiError) || (error.status !== 400 && error.status !== 422)) throw error;
  }
  const { date, ...values } = payload;
  const fields = Object.keys(values) as WellnessField[];
  if (fields.length < 2) return fields;

  // One bad value refuses the whole check-in: save the others without it.
  const refused: WellnessField[] = [];
  for (const field of fields) {
    refused.push(...(await sendAcceptedValues({ date, [field]: values[field] })));
  }
  return refused;
}

/** Send what is queued for one day. Returns false when nothing was saved. */
async function flushDay(
  date: string,
  session: string,
  onRefused?: (refused: RefusedWellness) => void,
): Promise<boolean> {
  // Read again: an online save may have replaced values while an earlier entry was sent.
  const entry = (await withQueue(readQueue)).find((item) => item.payload.date === date);
  if (!entry || session !== wellnessQueueSession()) return false;
  const refused = await sendAcceptedValues(entry.payload);
  await clearEntryIfUnchanged(entry, session);
  if (refused.length > 0 && session === wellnessQueueSession()) {
    onRefused?.({ date, fields: refused });
  }
  return refused.length < Object.keys(entry.payload).length - 1;
}

/**
 * Flush every queued check-in, oldest first. Returns true if at least one
 * payload was synced. A failure part-way through keeps the un-synced entries
 * queued for the next attempt; it only rethrows when nothing synced at all.
 * Values that the server refuses leave the queue and are reported to `onRefused`.
 */
export async function flushPendingWellnessCheckin(
  onRefused?: (refused: RefusedWellness) => void,
): Promise<boolean> {
  if (!onlineManager.isOnline()) return false;
  const session = wellnessQueueSession();
  const entries = await withQueue(readQueue);

  let synced = false;
  for (const { payload } of entries) {
    try {
      const sent = await withWellnessUpload(payload.date, session, () =>
        flushDay(payload.date, session, onRefused),
      );
      if (session !== wellnessQueueSession()) return synced || sent;
      synced ||= sent;
    } catch (error) {
      // Almost certainly connectivity: stop here so the rest stay queued.
      if (!synced) throw error;
      console.warn('Partial offline wellness flush; remaining check-ins stay queued', error);
      return synced;
    }
  }
  return synced;
}
