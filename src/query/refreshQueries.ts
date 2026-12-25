import type { QueryClient, QueryKey } from '@tanstack/react-query';

import { settleWithin } from '@/src/lib/settleWithin';

const REFRESH_LIMIT_MS = 10_000;

/**
 * Refreshes what a confirmed write changed. The write counts without this: when the connection
 * drops, a refetch waits for the next one. So a save doesn't wait at all (`void`), and an action
 * whose button would offer the same thing again until the new data is there waits for a while.
 */
export function refreshQueries(client: QueryClient, ...queryKeys: QueryKey[]): Promise<void> {
  const refreshes = queryKeys.map((queryKey) => client.invalidateQueries({ queryKey }));
  return settleWithin(Promise.allSettled(refreshes), REFRESH_LIMIT_MS);
}
