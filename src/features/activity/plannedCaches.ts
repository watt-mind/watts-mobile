import type { QueryClient } from '@tanstack/react-query';

import { TODAY_QUERY_KEY } from '@/src/features/today/types';
import { refreshQueries } from '@/src/query/refreshQueries';

export const RECENT_ACTIVITY_QUERY_KEY = ['activity', 'recent'] as const;
export const UPCOMING_PLANNED_QUERY_KEY = ['activity', 'upcoming'] as const;
export const ACTIVITY_GLANCE_WORKOUTS_KEY = ['activity', 'glance', 'workouts'] as const;
export const ACTIVITY_GLANCE_PLANNED_KEY = ['activity', 'glance', 'planned'] as const;
const PLANNED_DETAIL_QUERY_KEY = ['activity', 'planned'] as const;
const PLANNED_FUELING_QUERY_KEY = ['activity', 'planned-fueling'] as const;
export const ACTIVE_PLAN_QUERY_KEY = ['plans', 'active'] as const;
export const PLAN_WEEK_SESSIONS_QUERY_KEY = ['plans', 'week-sessions'] as const;

export function plannedDetailQueryKey(id: string) {
  return [...PLANNED_DETAIL_QUERY_KEY, id] as const;
}

export function plannedFuelingQueryKey(id: string) {
  return [...PLANNED_FUELING_QUERY_KEY, id] as const;
}

/**
 * Refresh everything that shows planned workouts, after any change to one or more of them.
 * Without an id the change may have touched every planned workout. Fuel targets follow the plan.
 */
export async function invalidatePlannedWorkoutCaches(
  queryClient: QueryClient,
  id?: string,
): Promise<void> {
  const keys = [
    TODAY_QUERY_KEY,
    UPCOMING_PLANNED_QUERY_KEY,
    RECENT_ACTIVITY_QUERY_KEY,
    ACTIVITY_GLANCE_WORKOUTS_KEY,
    ACTIVITY_GLANCE_PLANNED_KEY,
    id ? plannedDetailQueryKey(id) : PLANNED_DETAIL_QUERY_KEY,
    id ? plannedFuelingQueryKey(id) : PLANNED_FUELING_QUERY_KEY,
    ACTIVE_PLAN_QUERY_KEY,
    PLAN_WEEK_SESSIONS_QUERY_KEY,
  ];
  // Not awaited: nobody waits for the fuel targets to finish editing a workout.
  void queryClient.invalidateQueries({ queryKey: ['nutrition'] });
  await refreshQueries(queryClient, ...keys);
}
