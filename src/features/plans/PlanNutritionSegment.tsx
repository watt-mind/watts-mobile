/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md · designed-as-app
 * pre-emit critique: P4 H4 E4 S4 R5 V4 — empty week = one CTA, not seven hollow cards
 */
import { useAnnounce } from '@/src/hooks/useAnnounce';
import { router, type Href } from 'expo-router';
import { useMemo, useState } from 'react';
import { Text, View } from 'react-native';

import { friendlyError } from '@/src/api/errors';
import { AnimatedPressable } from '@/src/components/AnimatedPressable';
import { BottomSheet } from '@/src/components/BottomSheet';
import { Button } from '@/src/components/Button';
import { Skeleton } from '@/src/components/Skeleton';
import { PlanNutritionStrategySegment } from '@/src/features/nutrition/PlanNutritionStrategySegment';
import {
  useGenerateNutritionPlanDraft,
  useNutritionPlanQuery,
  usePatchNutritionPlanMeal,
  useRegenerateDayFuelingPlan,
} from '@/src/features/nutrition/useNutrition';
import { isNutritionTrackingEnabled } from '@/src/features/profile/mapProfile';
import { useAthleteProfileQuery } from '@/src/features/profile/useProfile';
import { hapticError, hapticLight, hapticSuccess } from '@/src/lib/haptics';
import { APP_HREFS } from '@/src/linking/appHrefs';

import { EXCLUDED_FOOD_WARNING, ExcludedFoodWarning } from './ExcludedFoodWarning';
import { formatWeekRangeLabel, humanizeMealStatus } from './formatPlanCopy';
import { MealRecommendationPickerSheet } from './MealRecommendationPickerSheet';
import { useLocalToday } from '@/src/hooks/useLocalToday';
import { localDateFromYmd, weekRangeFromOffset } from '@/src/lib/date';
import { mapNutritionPlanDays, weekHasSelectedMeals } from './mapNutritionPlan';
import type { NutritionPlanApi, NutritionPlanMealView, NutritionPlanWindowView } from './types';
import { t, tn } from '@/src/i18n';

type NutritionSubmode = 'strategy' | 'plan';

function NutritionSubmodeSegment({
  mode,
  onChange,
}: {
  mode: NutritionSubmode;
  onChange: (mode: NutritionSubmode) => void;
}) {
  return (
    <View testID="plan-nutrition-submode" className="mb-1 flex-row items-center gap-4">
      {(['strategy', 'plan'] as const).map((value) => {
        const selected = mode === value;
        const label = value === 'strategy' ? t('Strategy') : t('Plan');
        return (
          <AnimatedPressable
            key={value}
            testID={`plan-nutrition-submode-${value}`}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={label}
            hitSlop={8}
            onPress={() => {
              if (value === mode) return;
              hapticLight();
              onChange(value);
            }}
            className="py-1"
          >
            <Text
              className={`text-sm font-semibold ${
                selected ? 'text-text-primary' : 'text-text-muted'
              }`}
            >
              {label}
            </Text>
            <View
              className={`mt-1 h-0.5 w-full rounded-full ${selected ? 'bg-brand' : 'bg-transparent'}`}
            />
          </AnimatedPressable>
        );
      })}
    </View>
  );
}

export function PlanNutritionSegment() {
  const profile = useAthleteProfileQuery();
  const trackingOn = isNutritionTrackingEnabled(profile.data);
  const [submode, setSubmode] = useState<NutritionSubmode>('strategy');
  const [weekOffset, setWeekOffset] = useState(0);
  const today = useLocalToday(profile.data?.timezone);
  const range = useMemo(
    () => weekRangeFromOffset(weekOffset, localDateFromYmd(today)),
    [weekOffset, today],
  );
  const planQuery = useNutritionPlanQuery(range.start, range.end, {
    enabled: trackingOn && submode === 'plan',
  });
  const generate = useGenerateNutritionPlanDraft();
  const regenDay = useRegenerateDayFuelingPlan();
  const patchMeal = usePatchNutritionPlanMeal();
  const [selectedDateKey, setSelectedDateKey] = useState<string | null>(null);
  const [pickerWindow, setPickerWindow] = useState<NutritionPlanWindowView | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useAnnounce(error);

  const plan = planQuery.data as NutritionPlanApi | null | undefined;
  const timeZone = profile.data?.timezone;
  const days = useMemo(
    () => mapNutritionPlanDays(plan ?? null, range, timeZone),
    [plan, range, timeZone],
  );
  const hasMeals = weekHasSelectedMeals(days);
  const selectedDay = useMemo(
    () => (selectedDateKey ? (days.find((d) => d.dateKey === selectedDateKey) ?? null) : null),
    [days, selectedDateKey],
  );
  // At midnight, the week can move on under an open day.
  if (selectedDateKey && !selectedDay && !pickerWindow) setSelectedDateKey(null);
  const weekLabel = formatWeekRangeLabel(range.start, range.end) ?? `${range.start} – ${range.end}`;
  // Browsed off the current week with Previous/Next — offer a way back, mirroring
  // PlanTrainingSegment's `browsingAway` + `jumpToCurrentWeek` pattern (CW-285).
  const browsingAway = weekOffset !== 0;

  if (profile.isLoading) {
    return <PlanNutritionSkeleton />;
  }

  if (!trackingOn) {
    return (
      <View testID="plan-nutrition-tracking-off" className="gap-4 px-6 pt-6">
        <Text accessibilityRole="header" className="text-2xl font-semibold text-text-primary">
          {t('Nutrition tracking is off')}
        </Text>
        <Text className="text-sm text-text-muted">
          {t('Turn on tracking in Settings → Nutrition to see strategy and plan meals here.')}
        </Text>
        <Button
          label={t('Open Nutrition settings')}
          onPress={() => router.push(APP_HREFS.settingsNutrition as Href)}
        />
      </View>
    );
  }

  const run = async (label: string, fn: () => Promise<unknown>) => {
    setError(null);
    setBusy(label);
    try {
      await fn();
      hapticSuccess();
    } catch (err) {
      hapticError();
      setError(friendlyError(err, t('Something went wrong')));
    } finally {
      setBusy(null);
    }
  };

  const jumpToCurrentWeek = () => {
    if (!browsingAway) return;
    hapticLight();
    setWeekOffset(0);
  };

  const openGrocery = () => {
    hapticLight();
    router.push(`${APP_HREFS.planGrocery}?start=${range.start}&end=${range.end}` as Href);
  };

  const generateDraft = () =>
    void run(t('Generating meal plan'), () =>
      generate.mutateAsync({ startDate: range.start, endDate: range.end }),
    );

  return (
    <View testID="plan-nutrition" className="gap-4 px-6 pb-10 pt-4">
      <NutritionSubmodeSegment mode={submode} onChange={setSubmode} />

      {submode === 'strategy' ? (
        <PlanNutritionStrategySegment enabled={trackingOn && submode === 'strategy'} />
      ) : null}

      {submode === 'plan' ? (
        <>
          {busy ? (
            <Text className="text-sm text-brand" testID="plan-nutrition-busy">
              {busy}…
            </Text>
          ) : null}
          {error ? (
            <View className="rounded-xl border border-danger/40 bg-tint-error p-3">
              <Text accessibilityLiveRegion="polite" className="text-sm text-danger">
                {error}
              </Text>
            </View>
          ) : null}

          <View className="flex-row items-center justify-between">
            <AnimatedPressable
              hitSlop={8}
              disabled={Boolean(busy)}
              onPress={() => {
                hapticLight();
                setWeekOffset((o) => o - 1);
              }}
              accessibilityRole="button"
              accessibilityLabel={t('Previous week')}
            >
              <Text className="text-sm font-semibold text-brand">{t('Previous')}</Text>
            </AnimatedPressable>
            <View className="items-center px-2">
              <Text className="text-sm font-semibold text-text-primary">{weekLabel}</Text>
              {browsingAway ? (
                <AnimatedPressable
                  hitSlop={8}
                  disabled={Boolean(busy)}
                  onPress={jumpToCurrentWeek}
                  accessibilityRole="button"
                  accessibilityLabel={t('Jump to this week')}
                  className="mt-1"
                  testID="plan-nutrition-this-week"
                >
                  <Text className="text-xs font-semibold text-brand">{t('This week')}</Text>
                </AnimatedPressable>
              ) : null}
            </View>
            <AnimatedPressable
              hitSlop={8}
              disabled={Boolean(busy)}
              onPress={() => {
                hapticLight();
                setWeekOffset((o) => o + 1);
              }}
              accessibilityRole="button"
              accessibilityLabel={t('Next week')}
            >
              <Text className="text-sm font-semibold text-brand">{t('Next')}</Text>
            </AnimatedPressable>
          </View>

          {planQuery.isLoading && !hasMeals && !plan ? (
            <PlanNutritionSkeleton compact />
          ) : plan === undefined ? (
            // Also offline, where the query waits: no error, no loading and no data.
            <View className="rounded-xl border border-danger/40 bg-tint-error p-4">
              <Text className="text-base text-danger">
                {friendlyError(planQuery.error, t('Failed to load plan'))}
              </Text>
              <AnimatedPressable
                hitSlop={8}
                onPress={() => void planQuery.refetch()}
                accessibilityRole="button"
                className="mt-3 self-start"
              >
                <Text className="text-sm font-semibold text-brand">{t('Retry')}</Text>
              </AnimatedPressable>
            </View>
          ) : (
            <>
              {!hasMeals ? (
                <View className="gap-3" testID="plan-nutrition-empty">
                  <Text className="text-sm text-text-muted">
                    {plan
                      ? t(
                          'There is a draft for this week, but no matching meals were found for it.',
                        )
                      : t(
                          'No meals selected this week yet. Generate a draft to fill fueling windows from your catalog.',
                        )}
                  </Text>
                  <Button
                    label={plan ? t('Regenerate draft') : t('Generate draft')}
                    onPress={generateDraft}
                    loading={Boolean(busy)}
                    disabled={Boolean(busy)}
                    testID="plan-nutrition-generate"
                  />
                  <AnimatedPressable
                    hitSlop={8}
                    disabled={Boolean(busy)}
                    onPress={openGrocery}
                    accessibilityRole="button"
                    accessibilityLabel={t('Grocery list')}
                    className="self-start py-1"
                  >
                    <Text className="text-sm font-semibold text-brand">{t('Grocery list')}</Text>
                  </AnimatedPressable>
                </View>
              ) : (
                <View className="flex-row items-center justify-between gap-3">
                  <Button
                    className="flex-1"
                    label={t('Regenerate draft')}
                    variant="secondary"
                    disabled={Boolean(busy)}
                    onPress={generateDraft}
                  />
                  <AnimatedPressable
                    hitSlop={8}
                    disabled={Boolean(busy)}
                    onPress={openGrocery}
                    accessibilityRole="button"
                    accessibilityLabel={t('Grocery list')}
                    className="py-1"
                  >
                    <Text className="text-sm font-semibold text-brand">{t('Grocery')}</Text>
                  </AnimatedPressable>
                </View>
              )}

              {days.length > 0 ? (
                <View className="mt-2">
                  {days.map((day) => (
                    <AnimatedPressable
                      key={day.dateKey}
                      onPress={() => {
                        hapticLight();
                        setSelectedDateKey(day.dateKey);
                      }}
                      hitSlop={8}
                      className="border-b border-border/80 py-3.5"
                      accessibilityRole="button"
                      accessibilityLabel={day.weekdayLabel}
                      accessibilityValue={{
                        text: [
                          day.trainingLabel,
                          day.targetCarbsTotal
                            ? t('{targetCarbsTotal}g carbs', {
                                targetCarbsTotal: day.targetCarbsTotal,
                              })
                            : null,
                          day.meals.some((meal) => meal.namesExcludedFood)
                            ? EXCLUDED_FOOD_WARNING
                            : null,
                        ]
                          .filter(Boolean)
                          .join(', '),
                      }}
                    >
                      <View className="flex-row items-start justify-between gap-2">
                        <View className="flex-1">
                          <Text className="text-base font-semibold text-text-primary">
                            {day.weekdayLabel}
                          </Text>
                          {day.trainingLabel ? (
                            <Text className="mt-0.5 text-xs text-text-muted">
                              {day.trainingLabel}
                            </Text>
                          ) : null}
                        </View>

                        {day.targetCarbsTotal ? (
                          <View className="items-end">
                            <Text className="text-sm font-semibold text-text-primary">
                              {t('{targetCarbsTotal}g carbs', {
                                targetCarbsTotal: day.targetCarbsTotal,
                              })}
                            </Text>
                            <Text className="text-xs text-text-muted">
                              {day.plannedCarbsTotal
                                ? t('{plannedCarbsTotal}g planned', {
                                    plannedCarbsTotal: day.plannedCarbsTotal,
                                  })
                                : t('0g planned')}
                            </Text>
                          </View>
                        ) : null}
                      </View>

                      <View className="mt-2 flex-row items-center justify-between gap-2">
                        <WindowCirclesIndicator windows={day.windows} />
                        <Text className="text-xs text-text-muted">
                          {day.meals.length === 0
                            ? day.windows.length > 0
                              ? tn(
                                  day.windows.length,
                                  '{count} window · no meals locked',
                                  '{count} windows · no meals locked',
                                )
                              : t('No meals selected')
                            : t('{locked} / {total} meals locked', {
                                locked: day.meals.length,
                                total: day.windows.length,
                              })}
                        </Text>
                      </View>
                      {day.meals.some((meal) => meal.namesExcludedFood) ? (
                        <ExcludedFoodWarning />
                      ) : null}
                    </AnimatedPressable>
                  ))}
                </View>
              ) : null}
            </>
          )}

          <BottomSheet
            visible={selectedDay != null && pickerWindow == null}
            onClose={() => setSelectedDateKey(null)}
            testID="plan-nutrition-day-sheet"
          >
            <Text
              accessibilityRole="header"
              className="mb-3 text-lg font-semibold text-text-primary"
            >
              {selectedDay?.weekdayLabel}
            </Text>
            {regenDay.variables === selectedDateKey && regenDay.data?.skipped ? (
              <Text accessibilityLiveRegion="polite" className="mb-2 text-sm text-text-primary">
                {t('The plan for this day is locked. Your existing fueling plan was kept.')}
              </Text>
            ) : null}
            <Button
              label={t('Regenerate day fueling')}
              variant="secondary"
              disabled={Boolean(busy)}
              onPress={() => {
                if (!selectedDateKey) return;
                void run(t('Regenerating day'), () => regenDay.mutateAsync(selectedDateKey));
              }}
            />
            <View className="mt-3 gap-2">
              {(selectedDay?.windows ?? []).length === 0 ? (
                <Text className="text-sm text-text-muted">
                  {t('No fueling windows for this day.')}
                </Text>
              ) : (
                (selectedDay?.windows ?? []).map((window) => (
                  <WindowRow
                    key={window.key}
                    window={window}
                    busy={Boolean(busy)}
                    onPick={() => {
                      hapticLight();
                      setPickerWindow(window);
                    }}
                    onAction={(action) => {
                      if (!window.meal) return;
                      void run(t('Updating meal'), () =>
                        patchMeal.mutateAsync({ mealId: window.meal!.id, action }),
                      );
                    }}
                  />
                ))
              )}
            </View>
            <View className="mt-4">
              <Button
                label={t('Close')}
                variant="secondary"
                onPress={() => setSelectedDateKey(null)}
              />
            </View>
          </BottomSheet>

          <MealRecommendationPickerSheet
            visible={pickerWindow != null}
            dateKey={selectedDateKey ?? ''}
            window={pickerWindow}
            onClose={() => setPickerWindow(null)}
          />
        </>
      ) : null}
    </View>
  );
}

function WindowCirclesIndicator({ windows }: { windows: NutritionPlanWindowView[] }) {
  if (!windows.length) return null;

  return (
    <View className="flex-row items-center gap-1.5 py-0.5">
      {windows.map((w, index) => {
        const isLocked = Boolean(w.meal);
        const status = w.meal?.status?.toUpperCase() ?? 'UNLOCKED';
        const isDone = status === 'DONE';
        const isSkipped = status === 'SKIPPED';
        const isPrePost = w.windowType.includes('PRE') || w.windowType.includes('POST');

        if (isDone) {
          return <View key={`${w.key}-${index}`} className="h-2.5 w-2.5 rounded-full bg-success" />;
        }

        if (isSkipped) {
          return (
            <View
              key={`${w.key}-${index}`}
              className="h-2.5 w-2.5 rounded-full border border-text-muted/40 bg-surface"
            />
          );
        }

        if (isLocked) {
          return <View key={`${w.key}-${index}`} className="h-2.5 w-2.5 rounded-full bg-brand" />;
        }

        return (
          <View
            key={`${w.key}-${index}`}
            className={`h-2.5 w-2.5 rounded-full border ${
              isPrePost ? 'border-modify/80 bg-modify/10' : 'border-text-muted/60 bg-transparent'
            }`}
          />
        );
      })}
    </View>
  );
}

function PlanNutritionSkeleton({ compact = false }: { compact?: boolean } = {}) {
  return (
    <View className={compact ? 'gap-2' : 'gap-3 px-6 pt-6'} testID="plan-nutrition-skeleton">
      {!compact ? (
        <>
          <Skeleton className="h-4 w-1/2 self-center" />
          <Skeleton className="h-11 w-full rounded-xl" />
          <Skeleton className="h-11 w-full rounded-xl" />
        </>
      ) : null}
      <Skeleton className="h-12 rounded-xl" />
      <Skeleton className="h-12 rounded-xl" />
      <Skeleton className="h-12 rounded-xl" />
    </View>
  );
}

function WindowRow({
  window,
  busy,
  onPick,
  onAction,
}: {
  window: NutritionPlanWindowView;
  busy: boolean;
  onPick: () => void;
  onAction: (action: 'complete' | 'skip' | 'unlock') => void;
}) {
  const targets = [
    window.targetCarbs > 0 ? t('{targetCarbs}g C', { targetCarbs: window.targetCarbs }) : null,
    window.targetProtein > 0
      ? t('{targetProtein}g P', { targetProtein: window.targetProtein })
      : null,
    window.targetKcal > 0 ? t('{targetKcal} kcal', { targetKcal: window.targetKcal }) : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const meta = [window.scheduledLabel, targets].filter(Boolean).join(' · ');

  if (!window.meal) {
    return (
      <View
        className="rounded-xl border border-dashed border-border bg-card px-3 py-3"
        testID={`plan-nutrition-window-empty-${window.key}`}
      >
        <Text className="text-sm font-medium text-text-primary">{window.label}</Text>
        {meta ? <Text className="mt-0.5 text-xs text-text-muted">{meta}</Text> : null}
        <Text className="mt-1 text-xs text-text-muted">{t('No meal locked')}</Text>
        <AnimatedPressable
          hitSlop={8}
          disabled={busy}
          onPress={onPick}
          className="mt-2 self-start"
          testID={`plan-nutrition-pick-${window.key}`}
          accessibilityRole="button"
          accessibilityLabel={t('Choose meal for {label}', { label: window.label })}
        >
          <Text className="text-sm font-semibold text-brand">{t('Choose meal')}</Text>
        </AnimatedPressable>
      </View>
    );
  }

  return (
    <View className="border-b border-border/80 py-3" testID={`plan-nutrition-window-${window.key}`}>
      <Text className="text-xs font-semibold uppercase tracking-wide text-text-muted">
        {window.label}
      </Text>
      {meta ? <Text className="mt-0.5 text-xs text-text-muted">{meta}</Text> : null}
      <MealActions meal={window.meal} busy={busy} onAction={onAction} onReplace={onPick} />
    </View>
  );
}

function MealActions({
  meal,
  busy,
  onAction,
  onReplace,
}: {
  meal: NutritionPlanMealView;
  busy: boolean;
  onAction: (action: 'complete' | 'skip' | 'unlock') => void;
  onReplace: () => void;
}) {
  return (
    <View className="mt-1">
      <Text className="text-sm font-medium text-text-primary">{meal.title}</Text>
      {meal.namesExcludedFood ? <ExcludedFoodWarning /> : null}
      <Text className="mt-0.5 text-xs text-text-muted">{humanizeMealStatus(meal.status)}</Text>
      <View className="mt-2 flex-row flex-wrap gap-4">
        <AnimatedPressable
          accessibilityRole="button"
          hitSlop={8}
          disabled={busy}
          onPress={() => onAction('complete')}
        >
          <Text className="text-sm font-semibold text-brand">{t('Done')}</Text>
        </AnimatedPressable>
        <AnimatedPressable
          accessibilityRole="button"
          hitSlop={8}
          disabled={busy}
          onPress={() => onAction('skip')}
        >
          <Text className="text-sm font-semibold text-text-muted">{t('Skip')}</Text>
        </AnimatedPressable>
        <AnimatedPressable
          accessibilityRole="button"
          hitSlop={8}
          disabled={busy}
          onPress={() => onAction('unlock')}
        >
          <Text className="text-sm font-semibold text-text-muted">{t('Unlock')}</Text>
        </AnimatedPressable>
        <AnimatedPressable
          accessibilityRole="button"
          hitSlop={8}
          disabled={busy}
          onPress={onReplace}
        >
          <Text className="text-sm font-semibold text-brand">{t('Replace')}</Text>
        </AnimatedPressable>
      </View>
    </View>
  );
}
