import {
  focusManager,
  type QueryClient,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';

import type { NutritionPlanApi, NutritionPlanMealApi } from '@/src/features/plans/types';
import { useAthleteToday } from '@/src/features/profile/useAthleteToday';
import { useEntryWithId } from '@/src/hooks/useEntryWithId';
import { confirmSave, refreshOnUncertainSave, refreshQueries } from '@/src/query/refreshQueries';

import {
  fetchLoggedNutritionDateKeys,
  fetchNextFuelingWindow,
  fetchNutritionActiveFeed,
  fetchNutritionExtendedWave,
  fetchNutritionGrocery,
  fetchNutritionPlan,
  fetchNutritionStrategy,
  fetchTodayNutrition,
  generateNutritionPlanDraft,
  lockNutritionPlanMeal,
  type MealRecommendationTrigger,
  type NutritionItemPatchPayload,
  type NutritionMealAction,
  patchNutritionItems,
  patchNutritionNotes,
  patchNutritionPlanMeal,
  quickAddHydration,
  regenerateDayFuelingPlan,
  requestMealRecommendationOptions,
  resetNutritionHydration,
} from './api';
import { pickTodayNutrition, removeItemFromDay, replaceItemInDay } from './mapNutrition';
import {
  mapActiveFuelFeed,
  mapEnergyHorizonPoints,
  mapNutritionStrategy,
  MOBILE_ENERGY_HORIZON_DAYS_AHEAD,
} from './mapNutritionStrategy';
import type { NutritionDayTotals } from './types';

export const TODAY_NUTRITION_KEY = ['nutrition', 'today'] as const;
export const NEXT_FUELING_WINDOW_KEY = ['nutrition', 'next-window'] as const;
export const NUTRITION_GLANCE_KEY = ['nutrition', 'glance', 'logged-days'] as const;
export const NUTRITION_STRATEGY_KEY = ['nutrition', 'strategy'] as const;
export const NUTRITION_EXTENDED_WAVE_KEY = ['nutrition', 'extended-wave'] as const;
export const NUTRITION_ACTIVE_FEED_KEY = ['nutrition', 'active-feed'] as const;

export function useTodayNutritionQuery(date: string, options?: { enabled?: boolean }) {
  const query = useQuery({
    queryKey: ['nutrition', 'day', date],
    queryFn: () => fetchTodayNutrition(date),
    enabled: options?.enabled ?? true,
  });
  return query.data?.totalsPending
    ? { ...query, data: undefined, isLoading: query.isFetching }
    : query;
}

function savedTotals(
  day: NutritionDayTotals,
  totals: Awaited<ReturnType<typeof patchNutritionItems>>['totals'],
): NutritionDayTotals {
  // The items alone cannot tell us the water attributed to a meal or imported from a device.
  if (
    !totals ||
    ![totals.calories, totals.carbs, totals.fat, totals.protein, totals.waterMl].every(
      Number.isFinite,
    )
  )
    return { ...day, totalsPending: true };
  const { calories, carbs, fat, protein, waterMl, isEmpty } = pickTodayNutrition(
    [{ ...totals, date: day.date }],
    day.date,
  );
  return {
    ...day,
    calories,
    carbs,
    fat,
    protein,
    waterMl,
    isEmpty: day.items.length === 0 && isEmpty,
    totalsPending: false,
  };
}

/** Shows a confirmed change of the days it concerns and refreshes what depends on them. */
function confirmDays(
  queryClient: QueryClient,
  isChanged: (day: NutritionDayTotals) => boolean,
  change: (day: NutritionDayTotals) => NutritionDayTotals,
): void {
  void confirmSave(queryClient, [['nutrition']], () =>
    queryClient.setQueriesData<NutritionDayTotals>({ queryKey: ['nutrition', 'day'] }, (day) =>
      day && isChanged(day) ? change(day) : day,
    ),
  );
}

export function usePatchNutritionItem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      nutritionId,
      payload,
    }: {
      nutritionId: string;
      payload: NutritionItemPatchPayload;
      date: string;
    }) => patchNutritionItems(nutritionId, payload),
    onSuccess: ({ items, totals }, { payload, date }) => {
      const saved = items.find((item) => item.id != null && item.id === payload.item?.id);
      confirmDays(
        queryClient,
        (day) => day.date === date,
        (day) => savedTotals(saved ? replaceItemInDay(day, saved) : day, totals),
      );
    },
    // The item may have changed elsewhere, so the next attempt has to start from the newest one.
    onError: () => {
      void refreshQueries(queryClient, ['nutrition']);
    },
  });
}

export function useDeleteNutritionItem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      nutritionId,
      mealType,
      itemId,
    }: {
      nutritionId: string;
      mealType: NutritionItemPatchPayload['mealType'];
      itemId: string;
      date: string;
    }) =>
      patchNutritionItems(nutritionId, {
        action: 'delete',
        mealType,
        itemId,
      }),
    onSuccess: ({ totals }, { date, itemId, mealType }) => {
      confirmDays(
        queryClient,
        (day) => day.date === date,
        (day) => savedTotals(removeItemFromDay(day, itemId, mealType), totals),
      );
    },
    onError: () => {
      void refreshQueries(queryClient, ['nutrition']);
    },
  });
}

export function usePatchNutritionNotes() {
  const queryClient = useQueryClient();
  return useMutation({
    onError: refreshOnUncertainSave(queryClient, ['nutrition']),
    mutationFn: ({ nutritionId, notes }: { nutritionId: string; notes: string | null }) =>
      patchNutritionNotes(nutritionId, notes),
    onSuccess: (_day, { nutritionId, notes }) => {
      confirmDays(
        queryClient,
        (day) => day.id === nutritionId || day.date === nutritionId,
        (day) => ({ ...day, notes }),
      );
    },
  });
}

export function useNextFuelingWindowQuery(options?: { enabled?: boolean }) {
  const query = useQuery({
    queryKey: NEXT_FUELING_WINDOW_KEY,
    queryFn: fetchNextFuelingWindow,
    enabled: options?.enabled ?? true,
  });
  const { refetch } = query;
  const [now, setNow] = useState(Date.now);
  const end = Date.parse(query.data?.endTime ?? '');
  const enabled = options?.enabled ?? true;
  useEffect(() => {
    if (!enabled || !Number.isFinite(end)) return;
    const expire = () => {
      const current = Date.now();
      if (current < end) return;
      setNow(current);
      void refetch({ cancelRefetch: false });
    };
    const timer = setTimeout(expire, Math.max(0, end - Date.now()));
    const off = focusManager.subscribe((focused) => {
      if (focused) expire();
    });
    return () => {
      clearTimeout(timer);
      off();
    };
  }, [enabled, end, refetch]);
  return end <= now ? { ...query, data: null } : query;
}

export function useQuickAddHydration() {
  const queryClient = useQueryClient();
  const sent = useRef<string | null>(null);
  const submit = useEntryWithId('water', (entry: Parameters<typeof quickAddHydration>[0], id) => {
    sent.current = id;
    return quickAddHydration({ ...entry, id });
  });
  const mutation = useMutation({
    mutationFn: submit,
    onSuccess: (waterMl, { date }) => {
      confirmDays(
        queryClient,
        (day) => day.date === date && typeof waterMl === 'number',
        (day) => ({ ...day, waterMl: waterMl!, isEmpty: day.isEmpty && waterMl === 0 }),
      );
    },
  });
  const { isError, variables, reset } = mutation;
  useEffect(() => {
    if (!isError || !variables || !sent.current) return;
    const id = sent.current;
    const check = () => {
      const day = queryClient.getQueryData<NutritionDayTotals>([
        'nutrition',
        'day',
        variables.date,
      ]);
      if (day?.items?.some((item) => item.id === id)) reset();
    };
    check();
    return queryClient.getQueryCache().subscribe((event) => {
      if (
        event.type === 'updated' &&
        event.action.type === 'success' &&
        event.query.queryKey[0] === 'nutrition'
      )
        check();
    });
  }, [isError, variables, reset, queryClient]);
  return mutation;
}

export function useNutritionGlanceLoggedDaysQuery(
  startYmd: string,
  endYmd: string,
  options?: { enabled?: boolean },
) {
  return useQuery({
    queryKey: [...NUTRITION_GLANCE_KEY, startYmd, endYmd] as const,
    queryFn: () => fetchLoggedNutritionDateKeys(startYmd, endYmd),
    enabled: options?.enabled ?? true,
    staleTime: 60_000,
  });
}

export const NUTRITION_PLAN_KEY = ['nutrition', 'plan'] as const;
export const NUTRITION_GROCERY_KEY = ['nutrition', 'grocery'] as const;

export function useNutritionPlanQuery(start: string, end: string, options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: [...NUTRITION_PLAN_KEY, start, end] as const,
    queryFn: () => fetchNutritionPlan(start, end),
    enabled: options?.enabled ?? true,
  });
}

export function useNutritionGroceryQuery(
  start: string,
  end: string,
  options?: { enabled?: boolean },
) {
  return useQuery({
    queryKey: [...NUTRITION_GROCERY_KEY, start, end] as const,
    queryFn: () => fetchNutritionGrocery(start, end),
    enabled: options?.enabled ?? true,
  });
}

export function useGenerateNutritionPlanDraft() {
  const queryClient = useQueryClient();
  return useMutation({
    onError: refreshOnUncertainSave(queryClient, NUTRITION_PLAN_KEY, NUTRITION_GROCERY_KEY),
    mutationFn: ({ startDate, endDate }: { startDate: string; endDate: string }) =>
      generateNutritionPlanDraft(startDate, endDate),
    onSuccess: async () => {
      await refreshQueries(queryClient, NUTRITION_PLAN_KEY, NUTRITION_GROCERY_KEY);
    },
  });
}

export function useRegenerateDayFuelingPlan() {
  const queryClient = useQueryClient();
  return useMutation({
    onError: refreshOnUncertainSave(queryClient, ['nutrition']),
    mutationFn: (date: string) => regenerateDayFuelingPlan(date),
    onSuccess: async () => {
      await refreshQueries(queryClient, NUTRITION_PLAN_KEY);
    },
  });
}

function withMealAction(
  meals: NutritionPlanMealApi[],
  mealId: string,
  action: NutritionMealAction,
): NutritionPlanMealApi[] {
  if (action === 'unlock') return meals.filter((meal) => meal.id !== mealId);
  if (action === 'replace') return meals;
  const status = action === 'complete' ? 'DONE' : 'SKIPPED';
  return meals.map((meal) => (meal.id === mealId ? { ...meal, status } : meal));
}

export function usePatchNutritionPlanMeal() {
  const queryClient = useQueryClient();
  return useMutation({
    onError: refreshOnUncertainSave(queryClient, ['nutrition']),
    mutationFn: ({
      mealId,
      action,
      meal,
    }: {
      mealId: string;
      action: NutritionMealAction;
      meal?: unknown;
    }) => patchNutritionPlanMeal(mealId, action, meal),
    onSuccess: async (_result, { mealId, action }) => {
      const refreshed = confirmSave(queryClient, [['nutrition']], () =>
        queryClient.setQueriesData<NutritionPlanApi | null>(
          { queryKey: NUTRITION_PLAN_KEY },
          (plan) =>
            plan?.meals ? { ...plan, meals: withMealAction(plan.meals, mealId, action) } : plan,
        ),
      );
      // Where another meal ends up is up to the server.
      if (action === 'replace') await refreshed;
    },
  });
}

export function useMealRecommendations() {
  return useMutation({
    mutationFn: (input: MealRecommendationTrigger) => requestMealRecommendationOptions(input),
  });
}

export function useLockNutritionPlanMeal() {
  const queryClient = useQueryClient();
  return useMutation({
    onError: refreshOnUncertainSave(queryClient, ['nutrition']),
    mutationFn: (input: {
      date: string;
      windowType: string;
      windowKey?: string;
      meal: unknown;
      slotName?: string;
    }) => lockNutritionPlanMeal(input),
    onSuccess: async () => {
      await refreshQueries(queryClient, ['nutrition']);
    },
  });
}

/** Strategy standing — fetch only when the Strategy segment is focused. */
export function useNutritionStrategyQuery(options: { enabled?: boolean } = {}) {
  const today = useAthleteToday();
  return useQuery({
    queryKey: [...NUTRITION_STRATEGY_KEY, today],
    queryFn: fetchNutritionStrategy,
    select: (payload) => mapNutritionStrategy(payload, today),
    enabled: options.enabled ?? true,
  });
}

export function useNutritionExtendedWaveQuery(options: { enabled?: boolean } = {}) {
  const today = useAthleteToday();
  return useQuery({
    queryKey: [...NUTRITION_EXTENDED_WAVE_KEY, MOBILE_ENERGY_HORIZON_DAYS_AHEAD, today] as const,
    queryFn: () => fetchNutritionExtendedWave(MOBILE_ENERGY_HORIZON_DAYS_AHEAD),
    select: mapEnergyHorizonPoints,
    enabled: options.enabled ?? true,
  });
}

export function useNutritionActiveFeedQuery(options: { enabled?: boolean } = {}) {
  const today = useAthleteToday();
  return useQuery({
    queryKey: [...NUTRITION_ACTIVE_FEED_KEY, today],
    queryFn: fetchNutritionActiveFeed,
    refetchInterval: 5 * 60_000,
    select: mapActiveFuelFeed,
    enabled: options.enabled ?? true,
  });
}

export function useResetNutritionHydrationMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    onError: refreshOnUncertainSave(queryClient, ['nutrition']),
    mutationFn: () => resetNutritionHydration(),
    onSuccess: async () => {
      await refreshQueries(queryClient, ['nutrition']);
    },
  });
}
