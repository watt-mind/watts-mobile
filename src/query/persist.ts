import AsyncStorage from '@react-native-async-storage/async-storage';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import { defaultShouldDehydrateQuery, type Query } from '@tanstack/react-query';
import type { PersistedClient } from '@tanstack/react-query-persist-client';

const PERSIST_KEY = 'watts.reactQuery.v2';
/** Written by builds that kept the whole profile; deleted, never read. */
const LEGACY_PERSIST_KEY = 'watts.reactQuery.v1';

const ACTIVITY_PERSIST_KINDS = new Set(['upcoming', 'recent', 'planned', 'detail']);

/**
 * Persist field-companion reads so relaunch / trailhead offline still shows
 * Today, activity list→detail, chat history, inbox, profile/wellness, PMC.
 */
export function shouldPersistQuery(query: Query): boolean {
  const key = query.queryKey;
  if (!Array.isArray(key) || key.length === 0) return false;
  const root = key[0];
  if (root === 'today') return true;
  if (root === 'chat') return true;
  if (root === 'profile') return true;
  if (root === 'wellness') return true;
  if (root === 'performance') return true;
  if (root === 'notifications' && key[1] === 'inbox') return true;
  if (root === 'activity') {
    return typeof key[1] === 'string' && ACTIVITY_PERSIST_KINDS.has(key[1]);
  }
  return false;
}

/**
 * Persist allowlist + TanStack's default (success-only). Overwriting the default
 * with a key check alone dehydrates pending queries; when they reject (e.g. PMC
 * 403), hydration logs "dehydrated as pending ended up rejecting".
 */
export function shouldDehydratePersistedQuery(query: Query): boolean {
  return defaultShouldDehydrateQuery(query) && shouldPersistQuery(query);
}

/** Profile fields nothing needs offline. AsyncStorage is plain text, so they stay out of it. */
const PRIVATE_PROFILE_FIELDS = new Set(['email', 'dob', 'aiContext']);

/**
 * The cache without those fields. They are left out rather than nulled, so a screen can tell
 * "not known yet" from "empty", and the profile is marked stale to be fetched again. Weight,
 * FTP and heart rates stay on purpose: the offline athlete screen shows them.
 */
export function redactPersistedClient(client: PersistedClient): PersistedClient {
  return {
    ...client,
    clientState: {
      ...client.clientState,
      queries: client.clientState.queries.map((query) => {
        const [root, kind] = query.queryKey;
        const data = query.state.data;
        if (root !== 'profile' || kind !== 'athlete' || typeof data !== 'object' || !data) {
          return query;
        }
        const kept = Object.fromEntries(
          Object.entries(data).filter(([field]) => !PRIVATE_PROFILE_FIELDS.has(field)),
        );
        return { ...query, state: { ...query.state, data: kept, isInvalidated: true } };
      }),
    },
  };
}

export async function removeLegacyPersistedCache(): Promise<void> {
  await AsyncStorage.removeItem(LEGACY_PERSIST_KEY);
}

export const queryPersister = createAsyncStoragePersister({
  storage: AsyncStorage,
  key: PERSIST_KEY,
  throttleTime: 1000,
  serialize: (client) => JSON.stringify(redactPersistedClient(client)),
});

/** Drop the persisted offline cache (e.g. after switching instance URL). */
export async function clearPersistedQueryCache(): Promise<void> {
  await AsyncStorage.removeItem(PERSIST_KEY);
  await removeLegacyPersistedCache();
}
