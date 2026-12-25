import AsyncStorage from '@react-native-async-storage/async-storage';
import { dehydrate, hydrate, QueryClient } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';

import { ApiError } from '@/src/api/errors';

import {
  clearPersistedQueryCache,
  forgetFailedRefreshes,
  redactPersistedClient,
  shouldDehydratePersistedQuery,
  shouldPersistQuery,
} from '../persist';

vi.mock('expo-crypto', () => import('@/src/test/mocks/expo-crypto-aes'));
vi.mock('@/src/storage/secureStorage', () => import('@/src/test/mocks/secure-storage'));

const PERSIST_KEY = 'watts.reactQuery.v3';
const LEGACY_PERSIST_KEYS = ['watts.reactQuery.v1', 'watts.reactQuery.v2'];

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

describe('data from before a failed refresh', () => {
  async function restoredAfter(error: Error) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const queryKey = ['activity', 'recent'];
    client.setQueryData(queryKey, ['ride']);
    await client.prefetchQuery({ queryKey, queryFn: () => Promise.reject(error) });
    expect(client.getQueryState(queryKey)?.status).toBe('error');

    const clientState = dehydrate(client, { shouldDehydrateQuery: shouldDehydratePersistedQuery });
    const saved = forgetFailedRefreshes({ timestamp: 1, buster: '', clientState });
    const nextStart = new QueryClient();
    hydrate(nextStart, JSON.parse(JSON.stringify(saved.clientState)));
    return nextStart.getQueryState(queryKey);
  }

  it('is there after a restart, to be refreshed', async () => {
    for (const error of [new Error('Failed (503)'), new ApiError('down', 503)]) {
      expect(await restoredAfter(error)).toMatchObject({
        data: ['ride'],
        status: 'success',
        error: null,
        isInvalidated: true,
      });
    }
  });

  it('is not kept when the server refused the request', async () => {
    expect(await restoredAfter(new ApiError('forbidden', 403))).toBeUndefined();
  });
});

describe('clearPersistedQueryCache', () => {
  it('removes the persisted cache entry so a subsequent sign-in cannot rehydrate it', async () => {
    await AsyncStorage.setItem(
      PERSIST_KEY,
      JSON.stringify({ clientState: { queries: [{ queryKey: ['today'] }] } }),
    );
    for (const key of LEGACY_PERSIST_KEYS) await AsyncStorage.setItem(key, '{}');
    expect(await AsyncStorage.getItem(PERSIST_KEY)).not.toBeNull();

    await clearPersistedQueryCache();

    expect(await AsyncStorage.getItem(PERSIST_KEY)).toBeNull();
    for (const key of LEGACY_PERSIST_KEYS) expect(await AsyncStorage.getItem(key)).toBeNull();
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
