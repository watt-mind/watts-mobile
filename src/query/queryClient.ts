import {
  type DefaultOptions,
  type Mutation,
  MutationCache,
  QueryCache,
  QueryClient,
} from '@tanstack/react-query';

import { httpStatus } from '@/src/api/errors';
import {
  AuthSessionEndedError,
  getAuthSessionGeneration,
  isAuthSessionCurrent,
} from '@/src/auth/authSessionGeneration';
import { observeCreations } from '@/src/lib/pendingCreations';

import { dependentKeys } from './dependencies';

/**
 * App-wide TanStack defaults.
 *
 * `networkMode: 'offlineFirst'` is deliberate. Athletes run self-hosted Coach
 * Watts instances on a LAN or VPN, and NetInfo's public-internet probe cannot
 * vouch for those (captive portals report the same). Under the default 'online'
 * mode TanStack pauses every fetch whenever `onlineManager` says offline, and a
 * paused promise never settles — `invalidateQueries`/`mutateAsync` simply hang,
 * which is how the activation wizard became a dead end. Attempt the request and
 * let it fail loudly instead.
 *
 * Nothing relies on the pausing behaviour: code that needs the connectivity
 * signal reads `onlineManager.isOnline()` directly (health orchestrator,
 * offline wellness queue, OfflineBanner via useOfflineCached).
 */
export const APP_QUERY_DEFAULTS: DefaultOptions = {
  queries: {
    retry: 1,
    staleTime: 30_000,
    refetchOnReconnect: true,
    // Keep cached field reads readable offline between launches.
    gcTime: 1000 * 60 * 60 * 24 * 7,
    networkMode: 'offlineFirst',
  },
  mutations: {
    networkMode: 'offlineFirst',
  },
};

type AnyMutation = Mutation<unknown, unknown, unknown, unknown>;

/**
 * A mutation can end after its athlete has signed out, when the same query keys hold the data
 * of the next one. It fails then, and its `onSuccess`, `onError` and `onSettled` don't run, so
 * that mutations may write to the cache without asking about the session themselves.
 */
function createMutationCache(): MutationCache {
  const startedIn = new WeakMap<AnyMutation, number>();

  const stopWhenEnded = (mutation: AnyMutation): boolean => {
    const session = startedIn.get(mutation);
    if (session === undefined || isAuthSessionCurrent(session)) return false;
    mutation.setOptions({
      ...mutation.options,
      onSuccess: undefined,
      onError: undefined,
      onSettled: undefined,
    });
    return true;
  };

  return new MutationCache({
    onMutate: (_variables, mutation) => {
      startedIn.set(mutation, getAuthSessionGeneration());
    },
    onSuccess: (_data, _variables, _context, mutation) => {
      if (stopWhenEnded(mutation)) throw new AuthSessionEndedError();
    },
    onError: (_error, _variables, _context, mutation) => {
      stopWhenEnded(mutation);
    },
  });
}

export function createAppQueryClient(): QueryClient {
  const client: QueryClient = new QueryClient({
    defaultOptions: APP_QUERY_DEFAULTS,
    mutationCache: createMutationCache(),
    queryCache: new QueryCache({
      onSuccess: observeCreations,
      onError(error, query) {
        const status = httpStatus(error);
        // Keep temporary failures readable offline. A removed record must stay
        // unavailable even if the next refresh fails to reach the server.
        if (query.meta?.detail && (status === 404 || status === 410)) {
          if (query.state.data !== undefined) query.setState({ data: undefined, dataUpdatedAt: 0 });
          // The lists that led here still show it.
          const lists = dependentKeys(
            query.queryKey[0] === 'events'
              ? 'race'
              : query.queryKey[1] === 'planned'
                ? 'schedule'
                : 'activity',
          );
          for (const queryKey of lists) {
            void client.invalidateQueries(
              {
                queryKey,
                predicate: (candidate) => !candidate.meta?.detail,
              },
              { cancelRefetch: false },
            );
          }
        }
      },
    }),
  });
  return client;
}
