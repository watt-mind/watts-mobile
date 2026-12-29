import { type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { httpStatus, isReachabilityError } from '@/src/api/errors';
import { fetchPlannedWorkoutDetail } from '@/src/features/activity/api';
import { invalidatePlannedWorkoutCaches } from '@/src/features/activity/plannedCaches';
import { followPlanJob } from '@/src/features/plans/api';
import { pollUntilDone } from '@/src/features/plans/jobPoller';
import { currentProfileDay } from '@/src/features/profile/profileDay';
import { useAthleteProfileQuery } from '@/src/features/profile/useProfile';
import { useLocalToday } from '@/src/hooks/useLocalToday';
import { refreshQueries } from '@/src/query/refreshQueries';

import { type AdHocWorkoutRequest, generateAdHocWorkout } from './adHocApi';
import {
  acceptRecommendation,
  type AcceptResult,
  fetchTodayView,
  generateTodayRecommendation,
} from './api';
import { mapTodayPayload, unfinishedAnalysis } from './mapTodayPayload';
import {
  type ActivityRecommendationApi,
  TODAY_QUERY_KEY,
  todayQueryKey,
  type TodayViewModel,
} from './types';
export { TODAY_QUERY_KEY, todayQueryKey };

const RUNNING_ANALYSIS_POLL_MS = 5_000;

export function useTodayQuery() {
  const today = useLocalToday(useAthleteProfileQuery().data?.timezone);
  return useQuery({
    queryKey: todayQueryKey(today),
    queryFn: fetchTodayView,
    // An analysis started elsewhere, or before the app was closed, finishes on its own.
    refetchInterval: (query) =>
      unfinishedAnalysis(query.state.data?.raw as ActivityRecommendationApi | null) === 'running'
        ? RUNNING_ANALYSIS_POLL_MS
        : false,
  });
}

const STRUCTURE_POLL_MS = 5_000;
const STRUCTURE_JOB_TIMEOUT_MS = 15 * 60_000;

async function hasSteps(plannedId: string): Promise<boolean> {
  return Boolean((await fetchPlannedWorkoutDetail(plannedId)).hasStructure);
}

/**
 * Accepting cleared the old steps of the session. Refresh it once the new ones are there.
 * Resolves to false when their job failed and the session has none.
 */
async function refreshOnceStructured(
  queryClient: QueryClient,
  plannedId: string,
  jobId: string | undefined,
): Promise<boolean> {
  let structured = true;
  try {
    const outcome = jobId
      ? await followPlanJob(jobId, {
          pollMs: STRUCTURE_POLL_MS,
          timeoutMs: STRUCTURE_JOB_TIMEOUT_MS,
        })
      : 'unknown';
    if (outcome === 'failed') {
      structured = await hasSteps(plannedId);
    } else if (outcome === 'unknown') {
      await pollUntilDone(async () => ({ done: await hasSteps(plannedId) }), {
        pollMs: STRUCTURE_POLL_MS,
      });
    }
  } catch {
    // Took too long, or could not be checked: show what there is.
  }
  await invalidatePlannedWorkoutCaches(queryClient, plannedId);
  return structured;
}

/**
 * Resolves to the changed session too; with older servers, the one of today's plan after the change.
 * `onStructureFailed` hears of a session whose queued steps could not be created.
 */
export function useAcceptRecommendation(onStructureFailed: (plannedId: string) => void) {
  const queryClient = useQueryClient();

  return useMutation({
    onError: (error, id) => {
      if (httpStatus(error) !== 409) {
        if (isReachabilityError(error)) void invalidatePlannedWorkoutCaches(queryClient);
        return;
      }
      // Older servers omit canAccept. Retire only the exact suggestion they just refused.
      void invalidatePlannedWorkoutCaches(queryClient).then(() => {
        queryClient.setQueriesData<TodayViewModel>(
          { queryKey: TODAY_QUERY_KEY, type: 'active' },
          (today) => {
            if (
              today?.recommendationId !== id ||
              !today.canAccept ||
              (today.raw as ActivityRecommendationApi | null)?.canAccept !== undefined
            )
              return undefined;
            return { ...today, canAccept: false };
          },
        );
      });
    },
    mutationFn: async (id: string) => {
      const { structureGeneration, structureJobId, plannedWorkoutId } = await acceptRecommendation(
        id,
      ).catch(async (error): Promise<AcceptResult> => {
        if (
          httpStatus(error) === 400 &&
          error instanceof Error &&
          /recommendation already accepted/i.test(error.message)
        )
          return {};
        if (isReachabilityError(error)) {
          const today = await fetchTodayView().catch(() => null);
          if (today?.recommendationId === id && today.userAccepted)
            return { plannedWorkoutId: today.plannedWorkout?.id };
        }
        throw error;
      });
      const refreshed = invalidatePlannedWorkoutCaches(queryClient, undefined, () =>
        queryClient.setQueriesData<TodayViewModel>({ queryKey: TODAY_QUERY_KEY }, (today) =>
          today?.raw && today.recommendationId === id
            ? mapTodayPayload({
                ...(today.raw as ActivityRecommendationApi),
                userAccepted: true,
              })
            : today,
        ),
      );
      let plannedId = plannedWorkoutId;
      if (!plannedId) {
        await refreshed;
        const { day } = currentProfileDay(queryClient);
        plannedId = queryClient.getQueryData<TodayViewModel>(todayQueryKey(day))?.plannedWorkout
          ?.id;
      }
      if (structureGeneration === 'queued' && plannedId) {
        void refreshOnceStructured(queryClient, plannedId, structureJobId).then((structured) => {
          if (!structured) onStructureFailed(plannedId);
        });
      }
      await refreshed;
      return { structureGeneration, plannedId };
    },
  });
}

export function useGenerateTodayRecommendation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (userFeedback?: string) => generateTodayRecommendation(userFeedback),
    // Not awaited: the sheet that waits for the request must not also wait for the refetch.
    onSuccess: () => {
      void refreshQueries(queryClient, TODAY_QUERY_KEY);
    },
  });
}

export function useGenerateAdHocWorkout() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: AdHocWorkoutRequest) => generateAdHocWorkout(payload),
    onSuccess: () => {
      void invalidatePlannedWorkoutCaches(queryClient);
    },
  });
}
