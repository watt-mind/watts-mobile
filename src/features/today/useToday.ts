import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { UPCOMING_PLANNED_QUERY_KEY } from '@/src/features/activity/useActivity';
import { useLocalToday } from '@/src/hooks/useLocalToday';

import { generateAdHocWorkout, type AdHocWorkoutRequest } from './adHocApi';
import { acceptRecommendation, fetchTodayView, generateTodayRecommendation } from './api';
import { unfinishedAnalysis } from './mapTodayPayload';
import { TODAY_QUERY_KEY, todayQueryKey, type ActivityRecommendationApi } from './types';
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

export function useAcceptRecommendation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => acceptRecommendation(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: TODAY_QUERY_KEY });
    },
  });
}

export function useGenerateTodayRecommendation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (userFeedback?: string) => generateTodayRecommendation(userFeedback),
    // Fail at once without a connection: a paused request would keep the sheet busy.
    networkMode: 'always',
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
    networkMode: 'always',
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: TODAY_QUERY_KEY });
      void queryClient.invalidateQueries({ queryKey: UPCOMING_PLANNED_QUERY_KEY });
    },
  });
}
