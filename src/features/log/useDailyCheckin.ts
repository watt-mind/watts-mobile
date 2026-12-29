import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { useAthleteProfileQuery } from '@/src/features/profile/useProfile';
import { useLocalToday } from '@/src/hooks/useLocalToday';
import { dependentKeys } from '@/src/query/dependencies';
import { confirmSave, refreshQueries } from '@/src/query/refreshQueries';

import {
  type DailyCheckin,
  fetchTodayDailyCheckin,
  generateDailyCheckin,
  submitDailyCheckinAnswers,
} from './dailyCheckinApi';

export const DAILY_CHECKIN_QUERY_KEY = ['log', 'dailyCheckin', 'today'] as const;

export function useDailyCheckinQuery() {
  // Yesterday's check-in, kept in the cache, must not count as today's.
  const profile = useAthleteProfileQuery();
  const today = useLocalToday(profile.data?.timezone);
  return useQuery({
    queryKey: [...DAILY_CHECKIN_QUERY_KEY, today],
    queryFn: fetchTodayDailyCheckin,
    staleTime: 30_000,
  });
}

export function useGenerateDailyCheckin() {
  const queryClient = useQueryClient();

  return useMutation({
    // `day` tells the screen which day it already asked questions for.
    mutationFn: ({ force }: { force: boolean; day: string }) => generateDailyCheckin(force),
    onSuccess: async () => {
      await refreshQueries(queryClient, DAILY_CHECKIN_QUERY_KEY);
    },
  });
}

export function useSubmitDailyCheckin() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      checkinId,
      answers,
      userNotes,
      questionTexts,
    }: {
      checkinId: string;
      answers: Record<string, 'YES' | 'NO'>;
      userNotes?: string;
      questionTexts?: Record<string, string>;
    }) => submitDailyCheckinAnswers(checkinId, answers, userNotes, questionTexts),
    onSuccess: (saved) => {
      void confirmSave(queryClient, [DAILY_CHECKIN_QUERY_KEY, ...dependentKeys('recovery')], () =>
        queryClient.setQueriesData<DailyCheckin | null>(
          { queryKey: DAILY_CHECKIN_QUERY_KEY },
          (cached) => (cached && cached.id === saved?.id ? { ...cached, ...saved } : cached),
        ),
      );
    },
  });
}
