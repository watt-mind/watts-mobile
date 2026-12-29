import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  assertAuthSessionCurrent,
  getAuthSessionGeneration,
} from '@/src/auth/authSessionGeneration';
import type {
  ActivePlanResponse,
  BlockCreateInput,
  PlanBlockApi,
} from '@/src/features/plans/types';
import type { JourneyEventPayload, RecoveryContextItem } from '@/src/features/recovery/types';

import { matchesFields } from './confirmWrite';

const STORAGE = 'watts.pendingCreations.v1';
/** After that, a similar entry is more likely a new one than a retry. */
export const RETRY_MS = 60 * 60 * 1000;
export type Creation = {
  id: string;
  kind: string;
  key: string;
  entry: object;
  at: number;
  /** What the form sent before it was corrected. The server may have any of these. */
  earlier?: object[];
};

/** Everything that was sent for this entry, oldest first. */
export function versionsOf<T extends object>({ earlier = [], entry }: Creation): T[] {
  return [...earlier, entry] as T[];
}

/** Requests under way, with the form that sent each. The same entry elsewhere is a second one. */
const underWay = new Map<string, object>();
let queue = Promise.resolve();
let empty = false;

function readRows(raw: string | null): Creation[] {
  try {
    const rows: unknown = JSON.parse(raw ?? '[]');
    if (!Array.isArray(rows)) return [];
    return rows.filter((row) => Math.abs(Date.now() - row?.at) < RETRY_MS);
  } catch {
    return [];
  }
}

// Persist before sending. A second sheet can submit while a refresh is retiring an ID.
function change<T>(update: (rows: Creation[]) => T) {
  const session = getAuthSessionGeneration();
  const task = queue.then(async () => {
    const raw = await AsyncStorage.getItem(STORAGE);
    assertAuthSessionCurrent(session);
    const rows = readRows(raw);
    const result = update(rows);
    const next = rows.length ? JSON.stringify(rows) : null;
    if (raw !== next) {
      if (next) await AsyncStorage.setItem(STORAGE, next);
      else await AsyncStorage.removeItem(STORAGE);
    }
    empty = !rows.length;
    return result;
  });
  queue = task.then(
    () => {},
    () => {},
  );
  return task;
}

export function clearPendingCreations() {
  const task = queue.then(() => AsyncStorage.removeItem(STORAGE));
  queue = task.catch(() => {});
  return task;
}

/** Unconfirmed entries that the new one may be meant to correct, unless it repeats one of them. */
export function findCreations(kind: string, key: string, related: (row: Creation) => boolean) {
  return change((rows) => {
    const candidates = rows.filter((row) => row.kind === kind && !underWay.has(row.id));
    return candidates.some((row) => row.key === key) ? [] : candidates.filter(related);
  });
}

/** Stores the attempt, or finds the one that it repeats. Call `endCreation` after the request. */
export function reserveCreation(attempt: Creation, form: object) {
  empty = false;
  return change((rows) => {
    let row = rows.find(({ id }) => id === attempt.id);
    row ??= rows.find(
      ({ id, kind, key }) =>
        kind === attempt.kind && key === attempt.key && (underWay.get(id) ?? form) === form,
    );
    if (!row) rows.push((row = { ...attempt }));
    row.at = Date.now();
    underWay.set(row.id, form);
    return row;
  });
}

export function endCreation(id: string) {
  underWay.delete(id);
}

export function reviseCreation(attempt: Creation) {
  return change((rows) => {
    const index = rows.findIndex((row) => row.id === attempt.id);
    if (index < 0) return false;
    rows[index] = attempt;
    return true;
  });
}

export function retireCreations(...ids: string[]) {
  return change((rows) => {
    for (let i = rows.length - 1; i >= 0; i--) if (ids.includes(rows[i]!.id)) rows.splice(i, 1);
  });
}

// Older servers assign their own IDs to blocks and symptoms.
export type NewBlock = { planId: string; input: BlockCreateInput; previous: string[] };

export function matchingBlocks(versions: NewBlock[], blocks: PlanBlockApi[]) {
  // Later versions may already have seen the new block.
  const previous = versions[0]?.previous ?? [];
  return blocks.filter(
    (block) =>
      !previous.includes(block.id) && versions.some(({ input }) => matchesFields(block, input)),
  );
}

export function matchingSymptoms(versions: JourneyEventPayload[], items: RecoveryContextItem[]) {
  return items.filter((item) =>
    versions.some(
      (original) =>
        item.kind === 'journey_event' &&
        item.startAt === original.timestamp &&
        item.category === original.category &&
        item.metadata?.eventType === original.eventType &&
        item.severity === original.severity &&
        (item.description ?? '') === (original.description ?? ''),
    ),
  );
}

function legacyReceipt(row: Creation, key: readonly unknown[], data: unknown) {
  if (row.kind === 'symptom' && key[0] === 'recovery-context' && Array.isArray(data))
    return matchingSymptoms(versionsOf(row), data).length === 1;
  if (row.kind === 'block' && key[0] === 'plans' && key[1] === 'active') {
    const { plan } = data as ActivePlanResponse;
    const versions = versionsOf<NewBlock>(row);
    return (
      plan?.id === versions[0]?.planId && matchingBlocks(versions, plan?.blocks ?? []).length === 1
    );
  }
  return false;
}

// Only network results count. An optimistic write or restored snapshot is not a receipt.
export function observeCreations(data: unknown, { queryKey }: { queryKey: readonly unknown[] }) {
  if (empty || !data || typeof data !== 'object') return;
  void change((rows) => {
    if (!rows.length) return;
    const ids = new Set<string>();
    function visit(value: unknown) {
      if (!value || typeof value !== 'object') return;
      for (const [key, child] of Object.entries(value)) {
        if (typeof child === 'string' && ['id', 'sourceRecordId', 'sourceRefId'].includes(key))
          ids.add(child);
        else if (typeof child === 'object') visit(child);
      }
    }
    visit(data);
    for (let i = rows.length - 1; i >= 0; i--)
      if (ids.has(rows[i]!.id) || legacyReceipt(rows[i]!, queryKey, data)) rows.splice(i, 1);
  }).catch(() => {});
}
