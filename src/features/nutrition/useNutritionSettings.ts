import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { ATHLETE_PROFILE_KEY } from '@/src/features/profile/useProfile';
import type { AthleteProfile } from '@/src/features/profile/types';
import { confirmSave } from '@/src/query/refreshQueries';

import { fetchNutritionSettings, saveNutritionSettings } from './nutritionSettingsApi';
import type { NutritionSettingsPayload, NutritionSettingsState } from './nutritionSettingsTypes';

export const NUTRITION_SETTINGS_KEY = ['nutrition', 'settings'] as const;

export function useNutritionSettingsQuery(options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: NUTRITION_SETTINGS_KEY,
    queryFn: fetchNutritionSettings,
    enabled: options?.enabled ?? true,
  });
}

export function useSaveNutritionSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    /** Resolves to the settings as saved: the answer lacks some, and reading them again can fail. */
    mutationFn: async (payload: NutritionSettingsPayload) => {
      await saveNutritionSettings(payload);
      return payload;
    },
    onSuccess: (saved) => {
      void confirmSave(queryClient, [['nutrition'], ATHLETE_PROFILE_KEY, ['today']], () => {
        queryClient.setQueryData<NutritionSettingsState>(
          NUTRITION_SETTINGS_KEY,
          (cached) => cached && { ...cached, ...saved },
        );
        const { nutritionTrackingEnabled } = saved;
        queryClient.setQueryData<AthleteProfile>(
          ATHLETE_PROFILE_KEY,
          (cached) => cached && { ...cached, nutritionTrackingEnabled },
        );
      });
    },
  });
}
