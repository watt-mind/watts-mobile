import type { QueryClient } from '@tanstack/react-query';

import type { ActivePlanResponse } from '@/src/features/plans/types';
import { mapTodayPayload } from '@/src/features/today/mapTodayPayload';
import {
  type ActivityRecommendationApi,
  TODAY_QUERY_KEY,
  type TodayViewModel,
} from '@/src/features/today/types';
import { syncWatchWorkouts } from '@/src/features/watch/watchSync';
import { localDateKey } from '@/src/lib/date';
import { dependentKeys } from '@/src/query/dependencies';
import { confirmSave, refreshQueries } from '@/src/query/refreshQueries';

import { mapCompletionLabel, mapPlannedListItem } from './mapActivity';
import type { PlannedDetail, PlannedListItem, PlannedListItemApi } from './types';

export const RECENT_ACTIVITY_QUERY_KEY = ['activity', 'recent'] as const;
export const UPCOMING_PLANNED_QUERY_KEY = ['activity', 'upcoming'] as const;
export const ACTIVITY_GLANCE_WORKOUTS_KEY = ['activity', 'glance', 'workouts'] as const;
export const ACTIVITY_GLANCE_PLANNED_KEY = ['activity', 'glance', 'planned'] as const;
const PLANNED_DETAIL_QUERY_KEY = ['activity', 'planned'] as const;
const PLANNED_FUELING_QUERY_KEY = ['activity', 'planned-fueling'] as const;
export const ACTIVE_PLAN_QUERY_KEY = ['plans', 'active'] as const;
export const PLAN_WEEK_SESSIONS_QUERY_KEY = ['plans', 'week-sessions'] as const;

/** The suggested change of the plan. */
export const PLAN_PROPOSAL_QUERY_KEY = ['plans', 'proposal'] as const;

export function plannedDetailQueryKey(id: string) {
  return [...PLANNED_DETAIL_QUERY_KEY, id] as const;
}

export function plannedFuelingQueryKey(id: string) {
  return [...PLANNED_FUELING_QUERY_KEY, id] as const;
}

/**
 * Refresh everything that shows planned workouts, after any change to one or more of them.
 * Without an id the change may have touched every planned workout. Fuel targets follow the plan.
 * `showSaved` puts what is known of the change into the cache first (see `confirmSave`).
 */
export async function invalidatePlannedWorkoutCaches(
  queryClient: QueryClient,
  id?: string,
  showSaved: () => void = () => {},
  race = false,
): Promise<void> {
  if (race || !id) {
    void syncWatchWorkouts();
    return confirmSave(queryClient, dependentKeys(race ? 'race' : 'schedule'), showSaved);
  }
  const keys = [
    TODAY_QUERY_KEY,
    UPCOMING_PLANNED_QUERY_KEY,
    RECENT_ACTIVITY_QUERY_KEY,
    ACTIVITY_GLANCE_WORKOUTS_KEY,
    ACTIVITY_GLANCE_PLANNED_KEY,
    plannedDetailQueryKey(id),
    plannedFuelingQueryKey(id),
    ACTIVE_PLAN_QUERY_KEY,
    PLAN_WEEK_SESSIONS_QUERY_KEY,
    PLAN_PROPOSAL_QUERY_KEY,
  ];
  // Not awaited: nobody waits for the fuel targets to finish editing a workout.
  void refreshQueries(queryClient, ['nutrition']);
  void syncWatchWorkouts();
  await confirmSave(queryClient, keys, showSaved);
}

/** What a save can change about a planned workout. */
export type PlannedChange = {
  date?: string;
  title?: string;
  type?: string;
  durationSec?: number;
  tss?: number | null;
  description?: string | null;
  completionStatus?: 'PENDING' | 'COMPLETED' | 'SKIPPED';
};

const PLANNED_LIST_KEYS = [
  UPCOMING_PLANNED_QUERY_KEY,
  ACTIVITY_GLANCE_PLANNED_KEY,
  PLAN_WEEK_SESSIONS_QUERY_KEY,
];

/** Changes the row with this id, or takes it out when it was deleted. */
function changeRow<Row extends { id?: string }>(
  rows: Row[],
  id: string,
  change: Partial<Row> | null,
): Row[] {
  if (!change) return rows.filter((row) => row.id !== id);
  return rows.map((row) => (row.id === id ? { ...row, ...change } : row));
}

/** Shows a confirmed change of one planned workout, or its deletion (`null`), wherever it is. */
export function confirmPlannedChange(
  queryClient: QueryClient,
  id: string,
  change: PlannedChange | null,
  race = false,
): Promise<void> {
  const completionStatus = change?.completionStatus;
  const apiChange = change && {
    ...change,
    ...(completionStatus ? { completed: completionStatus === 'COMPLETED' } : {}),
  };
  return invalidatePlannedWorkoutCaches(
    queryClient,
    id,
    () => {
      if (!change) {
        queryClient.removeQueries({ queryKey: plannedDetailQueryKey(id) });
        queryClient.removeQueries({ queryKey: plannedFuelingQueryKey(id) });
      } else {
        queryClient.setQueryData<PlannedDetail>(
          plannedDetailQueryKey(id),
          (detail) =>
            detail && {
              ...detail,
              ...change,
              ...(completionStatus
                ? {
                    completionLabel: mapCompletionLabel(completionStatus),
                    complianceActionable: completionStatus === 'PENDING' && !detail.isNote,
                  }
                : {}),
            },
        );
      }
      for (const queryKey of PLANNED_LIST_KEYS) {
        queryClient.setQueriesData<PlannedListItem[]>({ queryKey }, (rows) =>
          Array.isArray(rows) ? changeRow(rows, id, change) : rows,
        );
      }
      queryClient.setQueriesData<TodayViewModel>({ queryKey: TODAY_QUERY_KEY }, (today) => {
        const raw = today?.raw as ActivityRecommendationApi | null | undefined;
        if (raw?.plannedWorkout?.id !== id) return today;
        return mapTodayPayload({
          ...raw,
          plannedWorkout: apiChange && { ...raw.plannedWorkout, ...apiChange },
        });
      });
      queryClient.setQueryData<ActivePlanResponse>(ACTIVE_PLAN_QUERY_KEY, (active) =>
        active?.plan?.blocks
          ? {
              ...active,
              plan: {
                ...active.plan,
                blocks: active.plan.blocks.map((block) => ({
                  ...block,
                  weeks: block.weeks?.map((week) => ({
                    ...week,
                    workouts: week.workouts && changeRow(week.workouts, id, apiChange),
                  })),
                })),
              },
            }
          : active,
      );
    },
    race,
  );
}

/** Shows a workout that was just added in the lists of its days. */
export function confirmPlannedCreated(queryClient: QueryClient, created: unknown): Promise<void> {
  const row = (created as { workout?: PlannedListItemApi } | null)?.workout;
  const day = localDateKey(row?.date);
  return invalidatePlannedWorkoutCaches(queryClient, undefined, () => {
    if (!row?.id || !day) return;
    const item = mapPlannedListItem(row);
    const lists = queryClient.getQueriesData<PlannedListItem[]>({
      queryKey: PLAN_WEEK_SESSIONS_QUERY_KEY,
    });
    for (const [queryKey, rows] of lists) {
      const [start, end] = queryKey.slice(PLAN_WEEK_SESSIONS_QUERY_KEY.length) as string[];
      if (!Array.isArray(rows) || !start || !end || day < start || day > end) continue;
      queryClient.setQueryData(queryKey, [...rows.filter(({ id }) => id !== item.id), item]);
    }
  });
}
