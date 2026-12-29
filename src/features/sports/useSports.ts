import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { isReachabilityError } from '@/src/api/errors';
import { syncWatchWorkouts } from '@/src/features/watch/watchSync';
import { confirmWrite, matchesFields } from '@/src/lib/confirmWrite';
import { dependentKeys } from '@/src/query/dependencies';
import { confirmSave, refreshQueries } from '@/src/query/refreshQueries';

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
      confirmWrite(
        () => patchSportProfileThresholds(profile, patch),
        async () => {
          const profiles = await fetchSportProfiles();
          return matchesFields(
            profiles.find((item) => item.id === profile.id),
            patch,
          )
            ? profiles
            : undefined;
        },
      ),
    onError: (error) => {
      if (isReachabilityError(error)) {
        void syncWatchWorkouts();
        void refreshQueries(queryClient, ...dependentKeys('thresholds'));
      }
    },
    onSuccess: (profiles) => {
      void syncWatchWorkouts();
      void confirmSave(queryClient, dependentKeys('thresholds'), () =>
        queryClient.setQueryData(SPORT_PROFILES_KEY, profiles),
      );
    },
  });
}
