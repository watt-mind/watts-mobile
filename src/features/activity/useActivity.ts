import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type { DistanceUnits } from '@/src/features/profile/types';
import { useAthleteProfileQuery } from '@/src/features/profile/useProfile';
import { useLocalToday } from '@/src/hooks/useLocalToday';
import { localDateFromYmd, localDateKey } from '@/src/lib/date';
import { refreshQueries } from '@/src/query/refreshQueries';

import {
  completePlannedWorkout,
  fetchActivityPowerCurve,
  fetchActivityStreamCharts,
  fetchActivitySummary,
  fetchPlannedForActivityGlance,
  fetchPlannedFuelingPrep,
  fetchPlannedWorkoutDetail,
  fetchRecentActivities,
  fetchUpcomingPlanned,
  fetchWorkoutsForActivityGlance,
  requestWorkoutAnalysis,
  skipPlannedWorkout,
} from './api';
import { activityDetailQueryKey, activityDetailQueryPrefix } from './mapActivity';
import {
  ACTIVITY_GLANCE_PLANNED_KEY,
  ACTIVITY_GLANCE_WORKOUTS_KEY,
  confirmPlannedChange,
  invalidatePlannedWorkoutCaches,
  plannedDetailQueryKey,
  plannedFuelingQueryKey,
  RECENT_ACTIVITY_QUERY_KEY,
  UPCOMING_PLANNED_QUERY_KEY,
} from './plannedCaches';
import { isPlannedNote } from './plannedNote';
import { RECENT_ACTIVITY_LIMIT, UPCOMING_PLANNED_LIMIT, UPCOMING_WINDOW_DAYS } from './types';

export {
  ACTIVITY_GLANCE_PLANNED_KEY,
  ACTIVITY_GLANCE_WORKOUTS_KEY,
  activityDetailQueryKey,
  activityDetailQueryPrefix,
  RECENT_ACTIVITY_QUERY_KEY,
  UPCOMING_PLANNED_QUERY_KEY,
};

export function activityStreamsQueryKey(id: string) {
  return ['activity', 'streams', id] as const;
}

export function activityPowerCurveQueryKey(id: string) {
  return ['activity', 'power-curve', id] as const;
}

export function useRecentActivityQuery() {
  return useQuery({
    queryKey: RECENT_ACTIVITY_QUERY_KEY,
    queryFn: () => fetchRecentActivities(RECENT_ACTIVITY_LIMIT),
  });
}

export function useUpcomingPlannedQuery() {
  const today = useLocalToday(useAthleteProfileQuery().data?.timezone);
  return useQuery({
    queryKey: [...UPCOMING_PLANNED_QUERY_KEY, today] as const,
    select: (rows) => rows.filter((item) => !isPlannedNote(item)),
    queryFn: () =>
      fetchUpcomingPlanned({
        limit: UPCOMING_PLANNED_LIMIT,
        windowDays: UPCOMING_WINDOW_DAYS,
        start: localDateFromYmd(today),
      }),
  });
}

/** How far back finished activities are compared with the plan. */
const PLANNED_LOOKBACK_DAYS = 7;

/** Planned workouts of the last week through today, to pair with recent activities. */
export function useRecentPlannedQuery() {
  const end = localDateFromYmd(useLocalToday(useAthleteProfileQuery().data?.timezone));
  const start = new Date(end);
  start.setDate(start.getDate() - PLANNED_LOOKBACK_DAYS);
  return useActivityGlancePlannedQuery(start, end);
}

export function useActivityGlanceWorkoutsQuery(
  start: Date,
  end: Date,
  options?: { enabled?: boolean; timeZone?: string | null },
) {
  return useQuery({
    queryKey: [
      ...ACTIVITY_GLANCE_WORKOUTS_KEY,
      start.toISOString(),
      end.toISOString(),
      options?.timeZone,
    ] as const,
    queryFn: () => fetchWorkoutsForActivityGlance(start, end, options?.timeZone),
    staleTime: 60_000,
    enabled: options?.enabled ?? true,
  });
}

export function useActivityGlancePlannedQuery(start: Date, end: Date) {
  return useQuery({
    queryKey: [...ACTIVITY_GLANCE_PLANNED_KEY, start.toISOString(), end.toISOString()] as const,
    queryFn: () => fetchPlannedForActivityGlance(start, end),
    staleTime: 60_000,
  });
}

export function useActivitySummaryQuery(id: string | undefined) {
  // Units belong in the key, not in the queryFn: reading them via getQueryData meant a
  // deep link that opened before the profile resolved baked the 'Kilometers' fallback
  // into a cache entry that nothing could invalidate (CW-491).
  const profileQuery = useAthleteProfileQuery();
  const distanceUnits: DistanceUnits = profileQuery.data?.distanceUnits ?? 'Kilometers';
  return useQuery({
    meta: { detail: true },
    queryKey: activityDetailQueryKey(id ?? '', distanceUnits),
    queryFn: () => fetchActivitySummary(id!, distanceUnits),
    enabled: Boolean(id),
    refetchInterval: (query) => {
      const phase = query.state.data?.analysis.phase;
      // Keep the detail screen fresh while server-side analysis runs.
      return phase === 'analyzing' ? 5000 : false;
    },
  });
}

export function useRequestWorkoutAnalysis(id: string | undefined) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => requestWorkoutAnalysis(id!),
    onSuccess: async () => {
      if (!id) return;
      await refreshQueries(queryClient, activityDetailQueryPrefix(id), RECENT_ACTIVITY_QUERY_KEY);
    },
  });
}

export function useActivityStreamsQuery(id: string | undefined) {
  return useQuery({
    queryKey: activityStreamsQueryKey(id ?? ''),
    queryFn: () => fetchActivityStreamCharts(id!),
    enabled: Boolean(id),
    staleTime: 60_000,
  });
}

export function useActivityPowerCurveQuery(id: string | undefined) {
  return useQuery({
    queryKey: activityPowerCurveQueryKey(id ?? ''),
    queryFn: () => fetchActivityPowerCurve(id!),
    enabled: Boolean(id),
    staleTime: 60_000,
  });
}

export function usePlannedDetailQuery(id: string | undefined) {
  return useQuery({
    meta: { detail: true },
    queryKey: plannedDetailQueryKey(id ?? ''),
    queryFn: () => fetchPlannedWorkoutDetail(id!),
    enabled: Boolean(id),
  });
}

export function useCompletePlannedWorkout(id: string | undefined, date?: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (options?: { workoutId?: string }) =>
      completePlannedWorkout(id!, { ...options, sourceDate: localDateKey(date) ?? undefined }),
    onError: () => {
      void invalidatePlannedWorkoutCaches(queryClient, id);
    },
    onSuccess: () => {
      void confirmPlannedChange(queryClient, id!, { completionStatus: 'COMPLETED' });
    },
  });
}

export function useSkipPlannedWorkout(id: string | undefined, date?: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => skipPlannedWorkout(id!, localDateKey(date) ?? undefined),
    onError: () => {
      void invalidatePlannedWorkoutCaches(queryClient, id);
    },
    onSuccess: () => {
      void confirmPlannedChange(queryClient, id!, { completionStatus: 'SKIPPED' });
    },
  });
}

export function usePlannedFuelingQuery(
  id: string | undefined,
  options: { strategy?: string | null; enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: [...plannedFuelingQueryKey(id ?? ''), options.strategy ?? null],
    queryFn: () => fetchPlannedFuelingPrep(id!, options.strategy),
    enabled: Boolean(id) && (options.enabled ?? true),
    staleTime: 60_000,
  });
}
