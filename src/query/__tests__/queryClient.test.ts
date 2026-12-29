import { MutationObserver } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';

import { AuthSessionEndedError, bumpAuthSessionGeneration } from '@/src/auth/authSessionGeneration';

import { APP_QUERY_DEFAULTS, createAppQueryClient } from '../queryClient';

describe('app query client defaults', () => {
  it('uses offlineFirst for queries and mutations', () => {
    // 'online' pauses fetches whenever NetInfo cannot reach the public internet,
    // and a paused promise never settles — self-hosted LAN/VPN instances and
    // captive portals would hang the app instead of erroring. (CW-466)
    expect(APP_QUERY_DEFAULTS.queries?.networkMode).toBe('offlineFirst');
    expect(APP_QUERY_DEFAULTS.mutations?.networkMode).toBe('offlineFirst');
  });

  it('applies those defaults to a constructed client', () => {
    const client = createAppQueryClient();
    const defaults = client.getDefaultOptions();
    expect(defaults.queries?.networkMode).toBe('offlineFirst');
    expect(defaults.mutations?.networkMode).toBe('offlineFirst');
  });

  it('keeps the persisted-cache lifetime and reconnect refetch', () => {
    const defaults = createAppQueryClient().getDefaultOptions();
    expect(defaults.queries?.gcTime).toBe(1000 * 60 * 60 * 24 * 7);
    expect(defaults.queries?.refetchOnReconnect).toBe(true);
    expect(defaults.queries?.staleTime).toBe(30_000);
  });
});

describe('a mutation that outlives its session', () => {
  async function run(end: 'success' | 'error', signOut: boolean) {
    let settle!: () => void;
    const slow = new Promise<void>((resolve) => (settle = resolve));
    const callbacks = { onSuccess: vi.fn(), onError: vi.fn(), onSettled: vi.fn() };
    const result = new MutationObserver(createAppQueryClient(), {
      mutationFn: async () => {
        await slow;
        if (end === 'error') throw new Error('500');
        return 'saved';
      },
      ...callbacks,
    })
      .mutate(undefined)
      .catch((error: unknown) => error);
    if (signOut) bumpAuthSessionGeneration();
    settle();
    const outcome = await result;
    const called = Object.entries(callbacks).flatMap(([name, fn]) =>
      fn.mock.calls.length > 0 ? [name] : [],
    );
    return { outcome, called };
  }

  it('runs its callbacks while the session lasts', async () => {
    expect(await run('success', false)).toEqual({
      outcome: 'saved',
      called: ['onSuccess', 'onSettled'],
    });
    expect((await run('error', false)).called).toEqual(['onError', 'onSettled']);
  });

  it('fails without running them after the session', async () => {
    const { outcome, called } = await run('success', true);
    expect(outcome).toBeInstanceOf(AuthSessionEndedError);
    expect(called).toEqual([]);
    expect((await run('error', true)).called).toEqual([]);
  });
});

it('refreshes lists for a missing first visit without refetching other details', async () => {
  const client = createAppQueryClient();
  const list = ['activity', 'upcoming'];
  client.setQueryData(list, [{ id: 'gone' }]);
  const detail = (id: string) => ({
    queryKey: ['activity', 'planned', id],
    meta: { detail: true },
    retry: false,
  });
  await client.fetchQuery({ ...detail('other'), queryFn: async () => ({}) });
  await client
    .fetchQuery({
      ...detail('gone'),
      queryFn: async () => {
        throw { status: 404 };
      },
    })
    .catch(() => {});
  expect(client.getQueryState(list)?.isInvalidated).toBe(true);
  expect(client.getQueryState(detail('other').queryKey)?.isInvalidated).toBe(false);
});
