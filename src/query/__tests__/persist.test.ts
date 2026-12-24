import AsyncStorage from '@react-native-async-storage/async-storage';
import { describe, expect, it } from 'vitest';

import {
  clearPersistedQueryCache,
  redactPersistedClient,
  shouldDehydratePersistedQuery,
  shouldPersistQuery,
} from '../persist';

const PERSIST_KEY = 'watts.reactQuery.v2';
const LEGACY_PERSIST_KEY = 'watts.reactQuery.v1';

function query(key: unknown[], status: 'success' | 'pending' | 'error' = 'success') {
  return {
    queryKey: key,
    state: { status },
  } as unknown as Parameters<typeof shouldPersistQuery>[0];
}

describe('shouldPersistQuery', () => {
  it('persists today and activity list/detail/planned', () => {
    expect(shouldPersistQuery(query(['today']))).toBe(true);
    expect(shouldPersistQuery(query(['activity', 'recent']))).toBe(true);
    expect(shouldPersistQuery(query(['activity', 'upcoming']))).toBe(true);
    expect(shouldPersistQuery(query(['activity', 'planned', 'p1']))).toBe(true);
    expect(shouldPersistQuery(query(['activity', 'detail', 'a1']))).toBe(true);
  });

  it('does not persist heavy activity streams', () => {
    expect(shouldPersistQuery(query(['activity', 'streams', 'a1']))).toBe(false);
    expect(shouldPersistQuery(query(['activity', 'power-curve', 'a1']))).toBe(false);
  });

  it('persists chat, notifications, profile, wellness, pmc', () => {
    expect(shouldPersistQuery(query(['chat', 'rooms']))).toBe(true);
    expect(shouldPersistQuery(query(['chat', 'messages', 'r1']))).toBe(true);
    expect(shouldPersistQuery(query(['notifications', 'inbox']))).toBe(true);
    expect(shouldPersistQuery(query(['profile', 'dashboard']))).toBe(true);
    expect(shouldPersistQuery(query(['profile', 'athlete']))).toBe(true);
    expect(shouldPersistQuery(query(['wellness', 'today']))).toBe(true);
    expect(shouldPersistQuery(query(['wellness', 'trend', 'a', 'b']))).toBe(true);
    expect(shouldPersistQuery(query(['performance', 'pmc', 90]))).toBe(true);
  });

  it('skips unrelated keys', () => {
    expect(shouldPersistQuery(query(['notifications', 'preferences']))).toBe(false);
    expect(shouldPersistQuery(query(['settings', 'ai', 'lite']))).toBe(false);
    expect(shouldPersistQuery(query([]))).toBe(false);
  });
});

describe('shouldDehydratePersistedQuery', () => {
  it('only dehydrates successful allowlisted queries', () => {
    expect(shouldDehydratePersistedQuery(query(['performance', 'pmc', 90], 'success'))).toBe(true);
    expect(shouldDehydratePersistedQuery(query(['performance', 'pmc', 90], 'pending'))).toBe(false);
    expect(shouldDehydratePersistedQuery(query(['performance', 'pmc', 90], 'error'))).toBe(false);
    expect(shouldDehydratePersistedQuery(query(['settings', 'ai'], 'success'))).toBe(false);
  });
});

describe('clearPersistedQueryCache', () => {
  it('removes the persisted cache entry so a subsequent sign-in cannot rehydrate it', async () => {
    await AsyncStorage.setItem(
      PERSIST_KEY,
      JSON.stringify({ clientState: { queries: [{ queryKey: ['today'] }] } }),
    );
    await AsyncStorage.setItem(LEGACY_PERSIST_KEY, '{}');
    expect(await AsyncStorage.getItem(PERSIST_KEY)).not.toBeNull();

    await clearPersistedQueryCache();

    expect(await AsyncStorage.getItem(PERSIST_KEY)).toBeNull();
    expect(await AsyncStorage.getItem(LEGACY_PERSIST_KEY)).toBeNull();
  });
});

describe('redactPersistedClient', () => {
  const client = (queryKey: unknown[], data: unknown) =>
    ({
      timestamp: 1,
      buster: '',
      clientState: { mutations: [], queries: [{ queryKey, queryHash: 'h', state: { data } }] },
    }) as unknown as Parameters<typeof redactPersistedClient>[0];

  it('leaves private profile fields out and asks for a fresh profile', () => {
    const kept = { name: 'Ada', nickname: null, weightKg: 60, ftp: 250, weightUnits: 'Kilograms' };
    const redacted = redactPersistedClient(
      client(['profile', 'athlete'], {
        ...kept,
        email: 'ada@example.com',
        dob: '1990-01-01',
        aiContext: 'Recovering from an injury',
      }),
    );
    expect(redacted.clientState.queries[0]?.state.data).toEqual(kept);
    expect(redacted.clientState.queries[0]?.state.isInvalidated).toBe(true);
  });

  it('does not touch other queries', () => {
    const today = client(['today'], { email: 'kept as is' });
    expect(redactPersistedClient(today)).toEqual(today);
  });
});
