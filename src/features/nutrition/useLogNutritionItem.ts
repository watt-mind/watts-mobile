import { useState } from 'react';
import { entryRetry } from '@/src/lib/entryRetry';
import {
  onlineManager,
  useMutation,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';

import { instantDateKey } from '@/src/lib/date';
import { settleWithin } from '@/src/lib/settleWithin';
import { confirmSave } from '@/src/query/refreshQueries';

import { fetchTodayNutrition, logNutritionItem } from './api';
import { toNutritionUploadPayload, withLoggedDay, type MealSchedule } from './mapNutrition';
import { fetchNutritionSettings } from './nutritionSettingsApi';
import type { NutritionSettingsState } from './nutritionSettingsTypes';
import type { NutritionUploadPayload, NutritionDayTotals, NutritionQuickLogForm } from './types';
import { NUTRITION_SETTINGS_KEY } from './useNutritionSettings';

/** The usual hours of the meals are close enough, so a slow connection must not hold up a save. */
const SCHEDULE_LIMIT_MS = 3000;

/** When the athlete eats on an earlier day, as far as it is known soon. */
async function loadMealSchedule(queryClient: QueryClient, date: string): Promise<MealSchedule> {
  const dayKey = ['nutrition', 'day', date];
  if (onlineManager.isOnline()) {
    // Unlike `ensureQueryData`, these also wait for the refresh of an old answer.
    const requests = [
      queryClient.fetchQuery({ queryKey: dayKey, queryFn: () => fetchTodayNutrition(date) }),
      queryClient.fetchQuery({
        queryKey: NUTRITION_SETTINGS_KEY,
        queryFn: fetchNutritionSettings,
      }),
    ];
    await settleWithin(Promise.allSettled(requests), SCHEDULE_LIMIT_MS);
  }
  return {
    windows: queryClient.getQueryData<NutritionDayTotals>(dayKey)?.fuelingPlan?.windows,
    mealPattern:
      queryClient.getQueryData<NutritionSettingsState>(NUTRITION_SETTINGS_KEY)?.mealPattern,
  };
}

export type MealToLog = {
  form: NutritionQuickLogForm;
  date: string;
  /** When it was saved: without a connection, the request goes out later. */
  now: Date;
  timeZone?: string | null;
};

export function useLogNutritionItem() {
  const queryClient = useQueryClient();
  const [submit] = useState(() => entryRetry<NutritionUploadPayload>());
  return useMutation({
    mutationFn: async ({ form, date, now, timeZone }: MealToLog) => {
      const isEarlierDay = date !== instantDateKey(now, timeZone);
      const schedule = isEarlierDay ? await loadMealSchedule(queryClient, date) : undefined;
      return submit(
        { date, form },
        (requestId) => ({
          ...toNutritionUploadPayload(form, date, now, schedule, timeZone),
          requestId,
        }),
        logNutritionItem,
      );
    },
    // Not awaited: offline, the refetch would keep the sheet busy.
    onSuccess: (saved, { date }) => {
      void confirmSave(queryClient, [['nutrition']], () =>
        queryClient.setQueryData<NutritionDayTotals>(
          ['nutrition', 'day', date],
          (day) => day && (saved ? withLoggedDay(day, saved) : day),
        ),
      );
    },
  });
}
