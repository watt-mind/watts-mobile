import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/src/features/watch/watchSync', () => ({ syncWatchWorkouts: vi.fn(async () => {}) }));

import { syncWatchWorkouts } from '@/src/features/watch/watchSync';

import {
  ACTIVE_PLAN_QUERY_KEY,
  invalidatePlannedWorkoutCaches,
  PLAN_WEEK_SESSIONS_QUERY_KEY,
  plannedDetailQueryKey,
  plannedFuelingQueryKey,
  UPCOMING_PLANNED_QUERY_KEY,
} from '../plannedCaches';

const shared = [
  [...UPCOMING_PLANNED_QUERY_KEY, '2026-07-19'],
  [...PLAN_WEEK_SESSIONS_QUERY_KEY, '2026-07-13', '2026-07-19'],
  ACTIVE_PLAN_QUERY_KEY,
  ['nutrition', 'day', '2026-07-19'],
];
const own = (id: string) => [plannedDetailQueryKey(id), plannedFuelingQueryKey(id)];

async function staleAfter(id?: string) {
  const client = new QueryClient();
  const keys = [...shared, ...own('p1'), ...own('p2')];
  for (const key of keys) client.setQueryData(key, {});
  await invalidatePlannedWorkoutCaches(client, id);
  return keys.filter((key) => client.getQueryState(key)?.isInvalidated);
}

describe('invalidatePlannedWorkoutCaches', () => {
  it('refreshes the plan, the fuel targets and the changed workout', async () => {
    expect(await staleAfter('p1')).toEqual([...shared, ...own('p1')]);
  });

  it('refreshes every planned workout without an id', async () => {
    expect(await staleAfter()).toEqual([...shared, ...own('p1'), ...own('p2')]);
  });

  it('updates the workouts on Apple Watch', async () => {
    vi.mocked(syncWatchWorkouts).mockClear();
    await staleAfter('p1');
    expect(syncWatchWorkouts).toHaveBeenCalledOnce();
  });
});
