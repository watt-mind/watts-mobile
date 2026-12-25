import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';

import { fetchPlannedWorkoutDetail } from '@/src/features/activity/api';
import { invalidatePlannedWorkoutCaches } from '@/src/features/activity/plannedCaches';
import { pollUntilDone } from '@/src/features/plans/jobPoller';
import { useLocalToday } from '@/src/hooks/useLocalToday';

import { generateAdHocWorkout, type AdHocWorkoutRequest } from './adHocApi';
import { acceptRecommendation, fetchTodayView, generateTodayRecommendation } from './api';
import { unfinishedAnalysis } from './mapTodayPayload';
import {
  TODAY_QUERY_KEY,
  todayQueryKey,
  type ActivityRecommendationApi,
  type TodayViewModel,
} from './types';
export { TODAY_QUERY_KEY, todayQueryKey };

const RUNNING_ANALYSIS_POLL_MS = 5_000;

export function useTodayQuery() {
  const today = useLocalToday();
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

/** Accepting cleared the old steps of the session. Refresh it once the new ones are there. */
async function refreshOnceStructured(queryClient: QueryClient, plannedId: string): Promise<void> {
  try {
    await pollUntilDone(
      async () => ({ done: Boolean((await fetchPlannedWorkoutDetail(plannedId)).hasStructure) }),
      { pollMs: STRUCTURE_POLL_MS },
    );
  } catch {
    // Took too long, or could not be checked: show what there is.
  }
  await invalidatePlannedWorkoutCaches(queryClient, plannedId);
}

/** Resolves to the changed session too, as today's plan has it after the change. */
export function useAcceptRecommendation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: string) => {
      const { structureGeneration } = await acceptRecommendation(id);
      await invalidatePlannedWorkoutCaches(queryClient);
      const plannedId =
        queryClient.getQueryData<TodayViewModel>(todayQueryKey())?.plannedWorkout?.id;
      if (structureGeneration === 'queued' && plannedId) {
        void refreshOnceStructured(queryClient, plannedId);
      }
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
      void queryClient.invalidateQueries({ queryKey: TODAY_QUERY_KEY });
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
