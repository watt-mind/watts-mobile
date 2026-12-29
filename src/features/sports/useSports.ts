import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { syncWatchWorkouts } from '@/src/features/watch/watchSync';
import { dependentKeys } from '@/src/query/dependencies';
import { confirmSave } from '@/src/query/refreshQueries';

import { fetchSportProfiles, patchSportProfileThresholds } from './api';
import type { SportProfile, SportThresholdPatch } from './types';

export const SPORT_PROFILES_KEY = ['profile', 'sport-settings'] as const;

export function useSportProfilesQuery() {
  return useQuery({
    queryKey: SPORT_PROFILES_KEY,
    queryFn: fetchSportProfiles,
  });
}

export function usePatchSportThresholds() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ profile, patch }: { profile: SportProfile; patch: SportThresholdPatch }) =>
      patchSportProfileThresholds(profile, patch),
    onSuccess: (profiles) => {
      void syncWatchWorkouts();
      void confirmSave(queryClient, dependentKeys('thresholds'), () =>
        queryClient.setQueryData(SPORT_PROFILES_KEY, profiles),
      );
    },
  });
}
