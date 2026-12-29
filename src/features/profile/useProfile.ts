import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { isReachabilityError } from '@/src/api/errors';
import { syncWatchWorkouts } from '@/src/features/watch/watchSync';
import { confirmWrite, matchesFields } from '@/src/lib/confirmWrite';
import { dependentKeys } from '@/src/query/dependencies';
import { confirmSave, refreshQueries } from '@/src/query/refreshQueries';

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
import { LBS_TO_KG, mergeSavedProfile } from './mapProfile';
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

function profileWrite(
  write: () => Promise<AthleteProfile>,
  patch: AthleteMetricsPatch | UnitsLocalePatch | { language: string },
) {
  return confirmWrite(write, async () => {
    const stored = await fetchAthleteProfile();
    const expected = { ...patch };
    if ('weight' in expected && expected.weight != null && expected.weightUnits === 'Pounds')
      expected.weight *= LBS_TO_KG;
    return matchesFields({ ...stored, weight: stored.weightKg }, expected) ? stored : undefined;
  });
}
function metricKeys(patch: AthleteMetricsPatch) {
  const thresholds = 'ftp' in patch || 'lthr' in patch || 'maxHr' in patch;
  if (thresholds) void syncWatchWorkouts();
  return thresholds
    ? 'weight' in patch
      ? dependentKeys('thresholds', 'weight')
      : dependentKeys('thresholds')
    : dependentKeys('weight');
}

export function usePatchAthleteMetrics() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (patch: AthleteMetricsPatch) =>
      profileWrite(() => patchAthleteMetrics(patch), patch),
    onError: (error, patch) => {
      if (isReachabilityError(error)) void refreshQueries(queryClient, ...metricKeys(patch));
    },
    onSuccess: (profile, patch) => {
      const keys = metricKeys(patch);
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
    mutationFn: (patch: UnitsLocalePatch) => profileWrite(() => patchUnitsLocale(patch), patch),
    onError: (error) => {
      if (isReachabilityError(error)) void refreshQueries(queryClient, ...dependentKeys('units'));
    },
    onSuccess: (profile) => {
      void confirmSave(queryClient, dependentKeys('units'), () =>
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
    mutationFn: (language: string) =>
      profileWrite(() => patchCoachLanguage(language), { language }),
    onError: (error) => {
      if (isReachabilityError(error)) void refreshQueries(queryClient, ATHLETE_PROFILE_KEY);
    },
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
