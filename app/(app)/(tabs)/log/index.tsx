/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md · designed-as-app */
import { router, useLocalSearchParams, usePathname, type Href } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-screens/experimental';

import { AnimatedPressable } from '@/src/components/AnimatedPressable';
import { Button } from '@/src/components/Button';
import { Skeleton } from '@/src/components/Skeleton';
import { WellnessCheckinSheet } from '@/src/features/log/WellnessCheckinSheet';
import { isDailyCheckinCompleted } from '@/src/features/log/isDailyCheckinCompleted';
import { resolveLogScreenIntent } from '@/src/features/log/logScreenIntent';
import { formFromWellness, formHasContent } from '@/src/features/log/mapLogForm';
import { useDailyCheckinQuery } from '@/src/features/log/useDailyCheckin';
import { useLogTabPreference } from '@/src/features/log/useLogTabPreference';
import { useTodayWellnessQuery } from '@/src/features/log/useLog';
import { MeasurementSheet } from '@/src/features/measurements/MeasurementSheet';
import { MeasurementsDetailSheet } from '@/src/features/measurements/MeasurementsDetailSheet';
import { formatMeasurement, formatMetricName } from '@/src/features/measurements/mapMeasurements';
import { useBodyMeasurementsQuery } from '@/src/features/measurements/useMeasurements';
import { HydrationQuickAddSheet } from '@/src/features/nutrition/HydrationQuickAddSheet';
import { LogMealSheet } from '@/src/features/nutrition/LogMealSheet';
import { NutritionDetailSheet } from '@/src/features/nutrition/NutritionDetailSheet';
import {
  formatFluid,
  formatMacroGrams,
  goalProgressPct,
} from '@/src/features/nutrition/mapNutrition';
import { useTodayNutritionQuery } from '@/src/features/nutrition/useNutrition';
import { isNutritionTrackingEnabled, weightUnit } from '@/src/features/profile/mapProfile';
import { useAthleteProfileQuery } from '@/src/features/profile/useProfile';
import { filterActiveToday, recoveryItemHref } from '@/src/features/recovery/mapRecovery';
import { useRecoveryContextQuery } from '@/src/features/recovery/useRecovery';
import { useKeyboardOverlap } from '@/src/hooks/useKeyboardOverlap';
import { useLocalToday } from '@/src/hooks/useLocalToday';
import { useTabScrollPadding } from '@/src/hooks/useTabScrollPadding';
import { hapticLight } from '@/src/lib/haptics';
import { localDateFromYmd } from '@/src/lib/date';
import { APP_HREFS } from '@/src/linking/appHrefs';
import { useThemeColors } from '@/src/theme/useThemeColors';
import { dateLocale, t, tc, tn } from '@/src/i18n';

export default function LogScreen() {
  const theme = useThemeColors();
  const params = useLocalSearchParams<{ section?: string; action?: string; t?: string }>();
  const pathname = usePathname();
  const { containerRef, overlap } = useKeyboardOverlap();
  const tabBottomPad = useTabScrollPadding(overlap);

  // Queries
  const { data: athleteProfile } = useAthleteProfileQuery();
  const nutritionEnabled = isNutritionTrackingEnabled(athleteProfile);
  const weightUnitLabel = weightUnit(athleteProfile);

  const today = useLocalToday(athleteProfile?.timezone);
  const { data: todayWellness, isLoading: wellnessLoading } = useTodayWellnessQuery(
    athleteProfile?.timezone,
  );
  const { data: dailyCheckin, isLoading: dailyCheckinLoading } = useDailyCheckinQuery();
  const { data: todayNutrition } = useTodayNutritionQuery(today);
  const { data: recoveryItems } = useRecoveryContextQuery();
  const { data: measurementsData } = useBodyMeasurementsQuery();
  const weightUnits = athleteProfile?.weightUnits ?? 'Kilograms';
  const distanceUnits = athleteProfile?.distanceUnits ?? 'Kilometers';
  const latestMeasurements = useMemo(
    () =>
      measurementsData?.latestByMetric.slice(0, 3).map((entry) => {
        const { value, unit } = formatMeasurement(entry, { weightUnits, distanceUnits });
        return {
          id: entry.id,
          name: formatMetricName(entry),
          value: `${value} ${unit}`,
        };
      }) ?? [],
    [measurementsData, weightUnits, distanceUnits],
  );

  const checkinCompleted = isDailyCheckinCompleted(dailyCheckin);
  const showCoachCheckinPending = !dailyCheckinLoading && !checkinCompleted;

  // Active recovery items for today
  const activeTodayRecovery = useMemo(
    () => (recoveryItems ? filterActiveToday(recoveryItems, today, athleteProfile?.timezone) : []),
    [recoveryItems, today, athleteProfile?.timezone],
  );
  // The coach check-in has its own line in the status card.
  const activeRecoveryCount = activeTodayRecovery.filter(
    (item) => item.kind !== 'daily_checkin',
  ).length;

  // Modal Sheet States
  const [mealSheetOpen, setMealSheetOpen] = useState(false);
  const [hydrationSheetOpen, setHydrationSheetOpen] = useState(false);
  const [wellnessSheetOpen, setWellnessSheetOpen] = useState(false);
  const [measurementSheetOpen, setMeasurementSheetOpen] = useState(false);
  const launchedPhotoTokenRef = useRef<string | null>(null);
  const untokenedCameraBusyRef = useRef(false);
  // The default-log-view preference opens its sheet once per screen instance,
  // and only when the athlete did not arrive through a deep link.
  const defaultViewAppliedRef = useRef(false);
  const { preference: logTabPreference, ready: logTabPreferenceReady } = useLogTabPreference();

  // Detail Sheet States
  const [nutritionDetailSheetOpen, setNutritionDetailSheetOpen] = useState(false);
  const [measurementsDetailSheetOpen, setMeasurementsDetailSheetOpen] = useState(false);

  useEffect(() => {
    const timeout = setTimeout(() => {
      // Single param-consumption mechanism: decide, act, then strip the params
      // so a still-mounted Log tab cannot re-open a sheet on the next switch.
      const intent = resolveLogScreenIntent({
        action: params.action,
        section: params.section,
        token: params.t,
        nutritionEnabled,
        onPhotoMealRoute: pathname.includes('photo-meal'),
        handledPhotoToken: launchedPhotoTokenRef.current,
        untokenedCameraBusy: untokenedCameraBusyRef.current,
        preference: logTabPreference,
        preferenceReady: logTabPreferenceReady,
        defaultViewApplied: defaultViewAppliedRef.current,
      });

      if (intent.markDefaultViewApplied) {
        defaultViewAppliedRef.current = true;
      }

      if (intent.handledPhotoToken != null) {
        launchedPhotoTokenRef.current = intent.handledPhotoToken;
      }
      if (intent.claimUntokenedCamera) {
        untokenedCameraBusyRef.current = true;
      }

      if (intent.clearParams.length > 0) {
        const next: Record<string, undefined> = {};
        for (const key of intent.clearParams) next[key] = undefined;
        router.setParams(next);
      }

      switch (intent.open) {
        case 'meal':
          setMealSheetOpen(true);
          break;
        case 'water':
          setHydrationSheetOpen(true);
          break;
        case 'wellness':
          setWellnessSheetOpen(true);
          break;
        case 'measurement':
          setMeasurementSheetOpen(true);
          break;
        case 'nutritionDetail':
          setNutritionDetailSheetOpen(true);
          break;
        case 'measurementsDetail':
          setMeasurementsDetailSheetOpen(true);
          break;
        case 'photoMealRoute':
          router.push('/(app)/(tabs)/log/photo-meal' as Href);
          break;
        default:
          break;
      }

      if (intent.releaseUntokenedCamera) {
        untokenedCameraBusyRef.current = false;
      }
    }, 0);
    return () => clearTimeout(timeout);
  }, [
    params.action,
    params.section,
    params.t,
    nutritionEnabled,
    pathname,
    logTabPreference,
    logTabPreferenceReady,
  ]);

  const wellnessInitialValues = useMemo(
    () =>
      todayWellness ? formFromWellness(todayWellness, athleteProfile?.weightUnits) : undefined,
    [todayWellness, athleteProfile?.weightUnits],
  );

  const isWellnessDone = todayWellness != null && formHasContent(formFromWellness(todayWellness));
  const todayDateStr = useMemo(
    () =>
      localDateFromYmd(today).toLocaleDateString(dateLocale(), {
        month: 'short',
        day: 'numeric',
      }),
    [today],
  );

  // Today's Entries Feed Items
  const todayEntries = useMemo(() => {
    const entries: {
      id: string;
      time: string;
      title: string;
      sub: string;
      type: 'wellness' | 'meal' | 'hydration' | 'recovery' | 'measurement';
      actionLabel: string;
      onAction: () => void;
    }[] = [];

    if (isWellnessDone && todayWellness) {
      entries.push({
        id: 'wellness-today',
        time: t('Today'),
        title: t('Daily Wellness Check-in'),
        sub: t('Mood {mood} · Sleep {sleepHours}h', {
          mood: todayWellness.mood ?? '—',
          sleepHours: todayWellness.sleepHours ?? '—',
        }),
        type: 'wellness',
        actionLabel: t('Edit'),
        onAction: () => setWellnessSheetOpen(true),
      });
    }

    if (todayNutrition && todayNutrition.waterMl > 0) {
      entries.push({
        id: 'hydration-today',
        time: t('Today'),
        title: t('Water Hydration'),
        sub: t('{fluid} logged', { fluid: formatFluid(todayNutrition.waterMl) }),
        type: 'hydration',
        actionLabel: t('Add More'),
        onAction: () => setHydrationSheetOpen(true),
      });
    }

    if (activeTodayRecovery.length > 0) {
      activeTodayRecovery.forEach((item) => {
        entries.push({
          id: `recovery-${item.id}`,
          time: t('Active'),
          title:
            item.kind === 'daily_checkin'
              ? item.label
              : t('Recovery: {label}', { label: item.label }),
          sub:
            item.severity != null
              ? t('Severity {severity}/10', { severity: item.severity })
              : (item.description ?? ''),
          type: 'recovery',
          actionLabel: t('View'),
          onAction: () => router.push(recoveryItemHref(item)),
        });
      });
    }

    const topMeasurement = latestMeasurements[0];
    if (topMeasurement) {
      entries.push({
        id: `measurement-${topMeasurement.id}`,
        time: t('Latest'),
        title: t('Measurement: {metricKey}', { metricKey: topMeasurement.name }),
        sub: topMeasurement.value,
        type: 'measurement',
        actionLabel: t('View'),
        onAction: () => setMeasurementsDetailSheetOpen(true),
      });
    }

    return entries;
  }, [isWellnessDone, todayWellness, todayNutrition, activeTodayRecovery, latestMeasurements]);

  return (
    <SafeAreaView
      testID="log-screen"
      edges={{ top: true }}
      style={{ flex: 1, backgroundColor: theme.surface }}
    >
      <View ref={containerRef} className="flex-1 bg-surface">
        <ScrollView
          className="flex-1"
          contentContainerClassName="content-column px-6 pt-4"
          contentContainerStyle={{ paddingBottom: tabBottomPad }}
          keyboardShouldPersistTaps="handled"
        >
          {/* Top Header */}
          <View className="mb-1 flex-row flex-wrap items-baseline justify-between gap-x-3">
            <Text accessibilityRole="header" className="text-2xl font-semibold text-text-primary">
              {t('Today’s Log')}
            </Text>
            <Text className="text-sm font-semibold text-text-muted">{todayDateStr}</Text>
          </View>

          {/* Primary status — first-viewport decision */}
          {wellnessLoading && !todayWellness ? (
            <Skeleton className="mt-2 h-14 w-full rounded-xl" />
          ) : (
            <View className="mt-2 rounded-xl border border-border bg-card p-3.5">
              <View className="flex-row items-center justify-between gap-3">
                <View className="min-w-0 flex-1 flex-row items-center gap-2.5">
                  <View
                    className="h-2.5 w-2.5 rounded-full"
                    style={{
                      backgroundColor: isWellnessDone ? theme.brand : theme.modify,
                    }}
                  />
                  <Text className="text-sm font-medium text-text-primary">
                    {isWellnessDone ? t('Wellness completed') : t('Wellness pending')}
                    {activeRecoveryCount > 0
                      ? ` · ${tn(activeRecoveryCount, '{count} recovery event', '{count} recovery events')}`
                      : ''}
                  </Text>
                </View>
                <Pressable
                  testID="wellness-checkin"
                  accessibilityRole="button"
                  accessibilityLabel={
                    isWellnessDone ? t('Update wellness check-in') : t('Wellness check-in')
                  }
                  hitSlop={8}
                  onPress={() => {
                    hapticLight();
                    setWellnessSheetOpen(true);
                  }}
                >
                  <Text className="text-sm font-semibold text-brand">
                    {isWellnessDone ? t('Update') : t('Check in')}
                  </Text>
                </Pressable>
              </View>
              {!isWellnessDone ? (
                <Button
                  className="mt-3"
                  label={t('Start wellness check-in')}
                  onPress={() => {
                    hapticLight();
                    setWellnessSheetOpen(true);
                  }}
                />
              ) : null}
              {showCoachCheckinPending ? (
                <View className="mt-3 border-t border-border/80 pt-3">
                  <View className="flex-row items-center justify-between gap-3">
                    <View className="min-w-0 flex-1 flex-row items-center gap-2.5">
                      <View
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: theme.modify }}
                      />
                      <Text className="text-sm font-medium text-text-primary">
                        {t('Coach check-in pending')}
                      </Text>
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={t('Start coach check-in')}
                      hitSlop={8}
                      onPress={() => {
                        hapticLight();
                        router.push(APP_HREFS.dailyCheckin as Href);
                      }}
                    >
                      <Text className="text-sm font-semibold text-brand">
                        {tc('button', 'Start')}
                      </Text>
                    </Pressable>
                  </View>
                </View>
              ) : null}
            </View>
          )}

          {/* Text-first write list (replaces icon grid) */}
          <Text
            accessibilityRole="header"
            className="mb-2.5 mt-6 text-xs font-semibold uppercase tracking-widest text-text-muted"
          >
            {t('Log')}
          </Text>
          <View className="overflow-hidden rounded-xl border border-border bg-card">
            {(
              [
                nutritionEnabled
                  ? {
                      testID: 'log-meal',
                      label: t('Log meal'),
                      detail: t('Food & macros'),
                      onPress: () => setMealSheetOpen(true),
                    }
                  : null,
                {
                  label: t('Add water'),
                  detail: t('Hydration presets'),
                  onPress: () => setHydrationSheetOpen(true),
                },
                {
                  label: t('Recovery event'),
                  detail: t('Illness, stress, injury'),
                  onPress: () => router.push('/(app)/recovery-event' as Href),
                },
                {
                  label: t('Measurement'),
                  detail: t('Weight, HR, body comp'),
                  onPress: () => setMeasurementSheetOpen(true),
                },
                {
                  label: t('Coach check-in'),
                  detail: t('Tailored readiness questions'),
                  onPress: () => router.push('/(app)/daily-checkin' as Href),
                },
              ] as ({
                testID?: string;
                label: string;
                detail: string;
                onPress: () => void;
              } | null)[]
            )
              .filter((row): row is NonNullable<typeof row> => row != null)
              .map((row, index, rows) => (
                <AnimatedPressable
                  key={row.label}
                  testID={row.testID}
                  accessibilityRole="button"
                  accessibilityLabel={row.label}
                  accessibilityValue={{ text: row.detail }}
                  className={`flex-row items-center px-4 py-3.5 ${
                    index < rows.length - 1 ? 'border-b border-border/80' : ''
                  }`}
                  onPress={() => {
                    hapticLight();
                    row.onPress();
                  }}
                >
                  <View className="min-w-0 flex-1">
                    <Text className="text-base font-medium text-text-primary">{row.label}</Text>
                    <Text className="mt-0.5 text-sm text-text-muted">{row.detail}</Text>
                  </View>
                  <Text className="ml-2 text-sm font-semibold text-brand">{t('Add')}</Text>
                </AnimatedPressable>
              ))}
          </View>

          {/* Today's Entries Timeline Feed */}
          <Text
            accessibilityRole="header"
            className="mb-2.5 mt-6 text-xs font-semibold uppercase tracking-widest text-text-muted"
          >
            {t('Today’s Entries')}
          </Text>

          {todayEntries.length === 0 ? (
            <View className="rounded-xl border border-border bg-card p-4">
              <Text className="text-sm text-text-muted">
                {t('No entries logged yet today. Use Log above to start.')}
              </Text>
            </View>
          ) : (
            <View className="gap-2">
              {todayEntries.map((entry) => (
                <View
                  key={entry.id}
                  className="flex-row items-center justify-between gap-3 rounded-xl border border-border bg-card p-3.5"
                >
                  <View className="flex-1 flex-row items-center gap-3">
                    <View className="rounded bg-border px-2 py-1">
                      <Text className="text-[11px] font-bold text-text-muted">{entry.time}</Text>
                    </View>
                    <View className="flex-1">
                      <Text className="text-sm font-semibold text-text-primary">{entry.title}</Text>
                      {entry.sub ? (
                        <Text className="text-xs text-text-muted">{entry.sub}</Text>
                      ) : null}
                    </View>
                  </View>

                  <Pressable
                    accessibilityRole="button"
                    hitSlop={8}
                    onPress={entry.onAction}
                    className="py-1 active:opacity-70"
                  >
                    <Text className="text-xs font-semibold text-brand">{entry.actionLabel}</Text>
                  </Pressable>
                </View>
              ))}
            </View>
          )}

          <Pressable
            testID="log-recovery-history"
            accessibilityRole="button"
            hitSlop={8}
            className="mt-3 self-start active:opacity-70"
            onPress={() => {
              hapticLight();
              router.push(APP_HREFS.recoveryHistory as Href);
            }}
          >
            <Text className="text-sm font-semibold text-brand">{t('Recovery events')}</Text>
          </Pressable>

          {/* Secondary Summary Cards */}
          {(nutritionEnabled && todayNutrition) || measurementsData ? (
            <Text
              accessibilityRole="header"
              className="mb-2.5 mt-8 text-xs font-semibold uppercase tracking-widest text-text-muted"
            >
              {t('Nutrition & Metrics Summary')}
            </Text>
          ) : null}

          {/* Nutrition Summary Card */}
          {nutritionEnabled && todayNutrition ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('Nutrition & Hydration Summary')}
              accessibilityValue={{
                text: [
                  `${todayNutrition.calories}${todayNutrition.caloriesGoal != null ? ` / ${t('{kcal} kcal', { kcal: todayNutrition.caloriesGoal })}` : ` ${t('kcal')}`}`,
                  formatFluid(todayNutrition.waterMl),
                ].join(', '),
              }}
              className="mb-3 rounded-xl border border-border bg-card p-4 active:opacity-80"
              onPress={() => {
                hapticLight();
                setNutritionDetailSheetOpen(true);
              }}
            >
              <View className="mb-2 flex-row items-center justify-between">
                <Text className="text-sm font-semibold text-text-primary">
                  {t('Nutrition & Hydration')}
                </Text>
                <Text className="text-xs font-semibold text-brand">{t('View Details ›')}</Text>
              </View>

              <View className="flex-row items-baseline gap-2">
                <Text className="text-xl font-extrabold text-text-primary">
                  {todayNutrition.calories}
                  <Text className="text-xs font-semibold text-text-muted">
                    {todayNutrition.caloriesGoal != null
                      ? ` / ${t('{kcal} kcal', { kcal: todayNutrition.caloriesGoal })}`
                      : ` ${t('kcal')}`}
                  </Text>
                </Text>
                {todayNutrition.caloriesGoal != null ? (
                  <Text className="text-xs font-semibold text-brand">
                    ({goalProgressPct(todayNutrition.calories, todayNutrition.caloriesGoal)}%)
                  </Text>
                ) : null}
              </View>

              <Text className="mt-1 text-xs text-text-muted">
                {t('Carbs {carbs}g · Protein {protein}g · Fat {fat}g', {
                  carbs: formatMacroGrams(todayNutrition.carbs),
                  protein: formatMacroGrams(todayNutrition.protein),
                  fat: formatMacroGrams(todayNutrition.fat),
                })}
              </Text>
            </Pressable>
          ) : null}

          {/* Body Measurements Summary Card */}
          {measurementsData ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('Body Measurements Summary')}
              accessibilityValue={{
                text: latestMeasurements.map((m) => `${m.name} ${m.value}`).join(', '),
              }}
              className="mb-3 rounded-xl border border-border bg-card p-4 active:opacity-80"
              onPress={() => {
                hapticLight();
                setMeasurementsDetailSheetOpen(true);
              }}
            >
              <View className="mb-2 flex-row items-center justify-between">
                <Text className="text-sm font-semibold text-text-primary">
                  {t('Body Measurements')}
                </Text>
                <Text className="text-xs font-semibold text-brand">{t('View Details ›')}</Text>
              </View>

              {latestMeasurements.length > 0 ? (
                <View className="flex-row flex-wrap gap-3">
                  {latestMeasurements.map((m) => (
                    <View key={m.id} className="rounded-lg bg-surface px-3 py-2">
                      <Text className="text-[11px] font-bold uppercase text-text-muted">
                        {m.name}
                      </Text>
                      <Text className="text-sm font-bold text-text-primary">{m.value}</Text>
                    </View>
                  ))}
                </View>
              ) : (
                <Text className="text-xs text-text-muted">
                  {t('No measurements recorded yet.')}
                </Text>
              )}
            </Pressable>
          ) : null}
        </ScrollView>

        {/* Modal Action Sheets */}
        <LogMealSheet
          visible={mealSheetOpen}
          onClose={() => {
            setMealSheetOpen(false);
            router.setParams({ action: undefined, t: undefined });
          }}
        />
        <HydrationQuickAddSheet
          visible={hydrationSheetOpen}
          onClose={() => setHydrationSheetOpen(false)}
          currentWaterMl={todayNutrition?.waterMl ?? 0}
          targetWaterMl={todayNutrition?.fluidGoalMl ?? null}
        />
        <WellnessCheckinSheet
          day={today}
          visible={wellnessSheetOpen}
          onClose={() => setWellnessSheetOpen(false)}
          initialValues={wellnessInitialValues}
          weightUnits={athleteProfile?.weightUnits}
          weightUnitLabel={weightUnitLabel}
        />
        <MeasurementSheet
          visible={measurementSheetOpen}
          onClose={() => setMeasurementSheetOpen(false)}
        />

        {/* Modal Detail Sheets */}
        <NutritionDetailSheet
          visible={nutritionDetailSheetOpen}
          onClose={() => setNutritionDetailSheetOpen(false)}
        />
        <MeasurementsDetailSheet
          visible={measurementsDetailSheetOpen}
          onClose={() => setMeasurementsDetailSheetOpen(false)}
        />
      </View>
    </SafeAreaView>
  );
}
