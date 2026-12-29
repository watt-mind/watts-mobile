import type { QueryKey } from '@tanstack/react-query';

import { isReachabilityError } from '@/src/api/errors';
import { settleWithin } from '@/src/lib/settleWithin';

const REFRESH_LIMIT_MS = 10_000;

/** The slice of QueryClient a refresh needs. */
export type RefreshClient = {
  cancelQueries: (filters: { queryKey: QueryKey }) => Promise<unknown>;
  invalidateQueries: (filters: { queryKey: QueryKey }) => Promise<unknown>;
};

/**
 * Reads the queries again after something changed at the server. A read that is still running may
 * have started before the change, so it is dropped: a refresh alone would settle for its answer
 * when it is the first one.
 *
 * When the connection drops, a refetch waits for the next one, so nobody waits for long.
 */
export function refreshQueries(client: RefreshClient, ...queryKeys: QueryKey[]): Promise<void> {
  for (const queryKey of queryKeys) void client.cancelQueries({ queryKey });
  const refreshes = queryKeys.map((queryKey) => client.invalidateQueries({ queryKey }));
  return settleWithin(Promise.allSettled(refreshes), REFRESH_LIMIT_MS);
}

/**
 * What every confirmed save does with the cache: `showSaved` puts the confirmed values there at
 * once, no older read can replace them, and the refresh of `queryKeys` follows on its own.
 *
 * A save doesn't wait for the result (`void`). Only an action whose outcome the refresh alone can
 * show, such as a generated plan, awaits it.
 */
export function confirmSave(
  client: RefreshClient,
  queryKeys: QueryKey[],
  showSaved: () => void,
): Promise<void> {
  for (const queryKey of queryKeys) void client.cancelQueries({ queryKey });
  showSaved();
  return refreshQueries(client, ...queryKeys);
}

export function refreshOnUncertainSave(client: RefreshClient, ...keys: QueryKey[]) {
  return (error: unknown) => {
    if (isReachabilityError(error)) void refreshQueries(client, ...keys);
  };
}
