import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { syncWatchWorkouts } from '@/src/features/watch/watchSync';
import { dependentKeys } from '@/src/query/dependencies';
import { confirmSave } from '@/src/query/refreshQueries';

import {
  fetchAiSettingsLite,
  fetchAthleteProfile,
  isAiSettingsBearerAvailable,
  patchAiSettingsLite,
  patchAthleteMetrics,
  patchCoachIdentityProfile,
  patchCoachLanguage,
  patchUnitsLocale,
} from './api';
import { mergeSavedProfile } from './mapProfile';
import { ATHLETE_PROFILE_KEY } from './profileDay';
import type {
  AiSettingsLite,
  AiSettingsLitePatch,
  AthleteMetricsPatch,
  AthleteProfile,
  CoachIdentityProfilePatch,
  UnitsLocalePatch,
} from './types';

export { ATHLETE_PROFILE_KEY };
export const AI_SETTINGS_LITE_KEY = ['settings', 'ai', 'lite'] as const;
export const AI_SETTINGS_AVAILABLE_KEY = ['settings', 'ai', 'available'] as const;

export function useAthleteProfileQuery() {
  return useQuery({
    queryKey: ATHLETE_PROFILE_KEY,
    queryFn: fetchAthleteProfile,
  });
}

export function usePatchAthleteMetrics() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (patch: AthleteMetricsPatch) => patchAthleteMetrics(patch),
    onSuccess: (profile, patch) => {
      const thresholds = 'ftp' in patch || 'lthr' in patch || 'maxHr' in patch;
      if (thresholds) void syncWatchWorkouts();
      const keys = thresholds
        ? 'weight' in patch
          ? dependentKeys('thresholds', 'weight')
          : dependentKeys('thresholds')
        : dependentKeys('weight');
      void confirmSave(queryClient, keys, () =>
        queryClient.setQueryData<AthleteProfile>(ATHLETE_PROFILE_KEY, (cached) =>
          mergeSavedProfile(cached, profile),
        ),
      );
    },
  });
}

export function usePatchUnitsLocale() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (patch: UnitsLocalePatch) => patchUnitsLocale(patch),
    onSuccess: (profile) => {
      void confirmSave(
        queryClient,
        [ATHLETE_PROFILE_KEY, ['activity'], ['today'], ['nutrition']],
        () =>
          queryClient.setQueryData<AthleteProfile>(ATHLETE_PROFILE_KEY, (cached) =>
            mergeSavedProfile(cached, profile),
          ),
      );
    },
  });
}

export function usePatchCoachLanguage() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: patchCoachLanguage,
    onSuccess: (profile) => {
      void confirmSave(queryClient, [ATHLETE_PROFILE_KEY], () =>
        queryClient.setQueryData<AthleteProfile>(ATHLETE_PROFILE_KEY, (cached) =>
          mergeSavedProfile(cached, profile),
        ),
      );
    },
  });
}

export function useAiSettingsAvailableQuery() {
  return useQuery({
    queryKey: AI_SETTINGS_AVAILABLE_KEY,
    queryFn: isAiSettingsBearerAvailable,
    staleTime: 60_000,
  });
}

export function useAiSettingsLiteQuery(enabled = true) {
  return useQuery({
    queryKey: AI_SETTINGS_LITE_KEY,
    queryFn: fetchAiSettingsLite,
    enabled,
  });
}

/** `aiError` is set when the profile was saved and the AI settings after it were not. */
export function usePatchCoachIdentity() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      profile: CoachIdentityProfilePatch;
      ai?: AiSettingsLitePatch;
      aiAvailable: boolean;
    }): Promise<{ profile: AthleteProfile; ai?: AiSettingsLite; aiError?: unknown }> => {
      const profile = await patchCoachIdentityProfile(input.profile);
      if (!input.aiAvailable || !input.ai || Object.keys(input.ai).length === 0) return { profile };
      try {
        return { profile, ai: await patchAiSettingsLite(input.ai) };
      } catch (aiError) {
        return { profile, aiError };
      }
    },
    onSuccess: ({ profile, ai }, input) => {
      void confirmSave(queryClient, [ATHLETE_PROFILE_KEY, AI_SETTINGS_LITE_KEY], () => {
        queryClient.setQueryData<AthleteProfile>(ATHLETE_PROFILE_KEY, (cached) =>
          mergeSavedProfile(cached, profile, input.profile),
        );
        if (ai) queryClient.setQueryData(AI_SETTINGS_LITE_KEY, ai);
      });
    },
  });
}
