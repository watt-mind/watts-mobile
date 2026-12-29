import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { ATHLETE_PROFILE_KEY } from '@/src/features/profile/useProfile';
import type { AthleteProfile } from '@/src/features/profile/types';
import { confirmSave, refreshOnUncertainSave } from '@/src/query/refreshQueries';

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
  const keys = [['nutrition'], ATHLETE_PROFILE_KEY, ['today']];
  return useMutation({
    onError: refreshOnUncertainSave(queryClient, ...keys),
    mutationFn: async (payload: Partial<NutritionSettingsPayload>) => ({
      saved: payload,
      recalculationFailed: await saveNutritionSettings(payload),
    }),
    onSuccess: ({ saved }) => {
      void confirmSave(queryClient, keys, () => {
        queryClient.setQueryData<NutritionSettingsState>(
          NUTRITION_SETTINGS_KEY,
          (cached) => cached && { ...cached, ...saved },
        );
        const { nutritionTrackingEnabled } = saved;
        if (nutritionTrackingEnabled !== undefined)
          queryClient.setQueryData<AthleteProfile>(
            ATHLETE_PROFILE_KEY,
            (cached) => cached && { ...cached, nutritionTrackingEnabled },
          );
      });
    },
  });
}
