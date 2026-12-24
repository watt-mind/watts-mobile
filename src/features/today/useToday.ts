import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { UPCOMING_PLANNED_QUERY_KEY } from '@/src/features/activity/useActivity';
import { useLocalToday } from '@/src/hooks/useLocalToday';

import { generateAdHocWorkout, type AdHocWorkoutRequest } from './adHocApi';
import { acceptRecommendation, fetchTodayView, generateTodayRecommendation } from './api';
import { TODAY_QUERY_KEY, todayQueryKey } from './types';
export { TODAY_QUERY_KEY, todayQueryKey };

export function useTodayQuery() {
  const today = useLocalToday();
  return useQuery({
    queryKey: todayQueryKey(today),
    queryFn: fetchTodayView,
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
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: TODAY_QUERY_KEY });
    },
  });
}

export function useGenerateAdHocWorkout() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: AdHocWorkoutRequest) => generateAdHocWorkout(payload),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: TODAY_QUERY_KEY });
      await queryClient.invalidateQueries({ queryKey: UPCOMING_PLANNED_QUERY_KEY });
    },
  });
}
