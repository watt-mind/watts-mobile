import { workoutFtp } from '@/src/features/activity/workoutTargets';
/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md · designed-as-app */
import { type Href, router, Stack, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';

import { friendlyError } from '@/src/api/errors';
import { useAuth } from '@/src/auth/AuthContext';
import { Button } from '@/src/components/Button';
import { type HeroStat, HeroStatTiles } from '@/src/components/HeroStatTiles';
import { OfflineBanner } from '@/src/components/OfflineBanner';
import { DetailSkeleton } from '@/src/components/Skeleton';
import { SportIcon } from '@/src/components/SportIcon';
import { openInstanceWeb } from '@/src/features/account/openInstanceWeb';
import { StructureProfile } from '@/src/features/activity/charts/StructureProfile';
import {
  buildStructureChartBlocks,
  formatActivityDate,
  formatDuration,
  formatStepDistance,
  formatStepDuration,
  mapPlannedStructure,
  mapZoneSummary,
  plannedWorkoutWebPath,
  refsFromAthlete,
  refsFromSnapshot,
  stepIntensity,
  withCurrentZones,
  zoneIndexFromBandName,
} from '@/src/features/activity/mapActivity';
import {
  useCompletePlannedWorkout,
  usePlannedDetailQuery,
  usePlannedFuelingQuery,
  useSkipPlannedWorkout,
} from '@/src/features/activity/useActivity';
import { openPlannedSessionDiscuss } from '@/src/features/coach/openSessionDiscuss';
import { PlanSessionEditorSheet } from '@/src/features/plans/PlanSessionEditorSheet';
import { useDeletePlannedWorkoutMutation } from '@/src/features/plans/usePlans';
import { isNutritionTrackingEnabled } from '@/src/features/profile/mapProfile';
import { useAthleteProfileQuery } from '@/src/features/profile/useProfile';
import { findSportProfile, paceUnitForSport } from '@/src/features/sports/mapSports';
import { useSportProfilesQuery } from '@/src/features/sports/useSports';
import { useAnnounce } from '@/src/hooks/useAnnounce';
import { useOfflineCached } from '@/src/hooks/useOfflineCached';
import { t } from '@/src/i18n';
import { localDateKey } from '@/src/lib/date';
import { humanizeWorkoutType } from '@/src/lib/humanizeWorkoutType';
import { APP_HREFS } from '@/src/linking/appHrefs';
import { zoneColor } from '@/src/theme/colors';
import { useThemeColors } from '@/src/theme/useThemeColors';

function plannedHeroStats(data: {
  durationSec: number | null;
  tss: number | null;
  workIntensityLabel: string | null;
}): HeroStat[] {
  const stats: HeroStat[] = [];
  const duration = formatDuration(data.durationSec);
  if (duration) stats.push({ label: t('Duration'), value: duration });
  if (data.tss != null && Number.isFinite(data.tss)) {
    stats.push({ label: 'TSS', value: String(Math.round(data.tss)) });
  }
  if (data.workIntensityLabel) {
    const ifValue = data.workIntensityLabel.replace(/^IF\s+/i, '').trim();
    stats.push({ label: 'IF', value: ifValue || data.workIntensityLabel });
  }
  return stats.slice(0, 3);
}

export default function PlannedWorkoutDetailScreen() {
  const theme = useThemeColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { instanceUrl } = useAuth();
  const { data, isLoading, isError, error, dataUpdatedAt, refetch } = usePlannedDetailQuery(id);
  const profileQuery = useAthleteProfileQuery();
  const nutritionOn = isNutritionTrackingEnabled(profileQuery.data);
  const fuelingQuery = usePlannedFuelingQuery(id, {
    strategy: data?.fuelingStrategy,
    enabled: nutritionOn && Boolean(data),
  });
  const completeMutation = useCompletePlannedWorkout(id, data?.date);
  const skipMutation = useSkipPlannedWorkout(id, data?.date);
  const deleteMutation = useDeletePlannedWorkoutMutation();
  const { showCachedOffline, lastUpdatedLabel } = useOfflineCached({
    data,
    isError,
    dataUpdatedAt,
  });
  const [zonesExpanded, setZonesExpanded] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  useAnnounce(actionError);
  const [editorOpen, setEditorOpen] = useState(false);

  const openWeb = async () => {
    const path = id ? plannedWorkoutWebPath(id) : '/';
    await openInstanceWeb(instanceUrl, path);
  };

  const statusLine = data
    ? [data.completionLabel, data.syncLabel].filter(Boolean).join(' · ')
    : null;

  const busy = completeMutation.isPending || skipMutation.isPending || deleteMutation.isPending;

  const { data: sportProfiles } = useSportProfilesQuery();
  const sport = useMemo(
    () => findSportProfile(sportProfiles ?? [], data?.type),
    [sportProfiles, data?.type],
  );
  const { ftp, lthr, maxHr } = profileQuery.data ?? {};
  const isOver = data ? !data.complianceActionable : false;
  const athleteRefs = useMemo(
    () => ({
      ...(isOver
        ? refsFromAthlete({ ...refsFromSnapshot(data?.structureSource), ...data?.storedThresholds })
        : refsFromAthlete(
            data?.exportThresholds ?? {
              ftp: workoutFtp(data?.type, sport, ftp),
              lthr: sport?.lthr ?? lthr,
              maxHr: sport?.maxHr ?? maxHr,
              thresholdPace: sport?.thresholdPace,
              ...data?.storedThresholds,
            },
          )),
      sport: data?.type,
    }),
    [data, isOver, sport, ftp, lthr, maxHr],
  );
  const structureSource = useMemo(
    () =>
      isOver
        ? data?.structureSource
        : withCurrentZones(data?.structureSource, data?.exportThresholds ?? sport?.raw),
    [isOver, data, sport],
  );
  const distanceUnits = profileQuery.data?.distanceUnits;
  const paceUnit = paceUnitForSport(
    { types: data?.type ? [data.type] : [], name: null },
    distanceUnits,
  );

  const chartBlocks = useMemo(() => {
    if (!data || data.structureIsStrength) return [];
    if (structureSource) {
      return buildStructureChartBlocks(structureSource, athleteRefs);
    }
    return data.structureChartBlocks;
  }, [data, structureSource, athleteRefs]);

  const structureSteps = useMemo(() => {
    if (!data) return [];
    if (data.structureIsStrength || !structureSource) return data.structureSteps;
    return mapPlannedStructure(structureSource, athleteRefs, paceUnit).steps;
  }, [data, structureSource, athleteRefs, paceUnit]);
  const zoneSummary = useMemo(
    () => (structureSource ? mapZoneSummary(structureSource, paceUnit) : null),
    [structureSource, paceUnit],
  );

  const onComplete = () => {
    Alert.alert(t('Mark complete?'), t('This marks the planned session as completed.'), [
      { text: t('Cancel'), style: 'cancel' },
      {
        text: t('Complete'),
        onPress: () => {
          setActionError(null);
          completeMutation.mutate(undefined, {
            onError: (err) => setActionError(friendlyError(err, t('Failed to complete workout'))),
          });
        },
      },
    ]);
  };

  const onSkip = () => {
    Alert.alert(t('Skip this workout?'), t('This marks the planned session as skipped.'), [
      { text: t('Cancel'), style: 'cancel' },
      {
        text: t('Skip'),
        style: 'destructive',
        onPress: () => {
          setActionError(null);
          skipMutation.mutate(undefined, {
            onError: (err) => setActionError(friendlyError(err, t('Failed to skip workout'))),
          });
        },
      },
    ]);
  };

  const onDelete = () => {
    if (!data) return;
    Alert.alert(
      t('Delete session?'),
      t('"{title}" will be removed from your plan. This cannot be undone.', { title: data.title }),
      [
        { text: t('Cancel'), style: 'cancel' },
        {
          text: t('Delete'),
          style: 'destructive',
          onPress: () => {
            setActionError(null);
            deleteMutation.mutate(data.id, {
              onSuccess: () => {
                if (router.canGoBack()) router.back();
                else router.replace(APP_HREFS.plan as Href);
              },
              onError: (err) => setActionError(friendlyError(err, t('Failed to delete workout'))),
            });
          },
        },
      ],
    );
  };

  return (
    <>
      <Stack.Screen options={{ title: t('Workout'), headerShown: true }} />
      {isLoading && !data ? (
        <DetailSkeleton />
      ) : isError && !data ? (
        <View className="content-column flex-1 bg-surface px-6 pt-6">
          <View className="rounded-xl border border-danger/40 bg-tint-error p-4">
            <Text className="text-base text-danger">
              {friendlyError(error, t('Failed to load workout'))}
            </Text>
            <Pressable
              accessibilityRole="button"
              className="mt-3"
              hitSlop={8}
              onPress={() => void refetch()}
            >
              <Text className="text-sm font-semibold text-brand">{t('Retry')}</Text>
            </Pressable>
          </View>
        </View>
      ) : data ? (
        <ScrollView
          className="flex-1 bg-surface"
          contentContainerClassName="content-column px-6 pb-10 pt-4"
        >
          <OfflineBanner visible={showCachedOffline} lastUpdatedLabel={lastUpdatedLabel} />
          <View className="flex-row items-center gap-3">
            <SportIcon type={data.type} size={40} />
            <Text
              accessibilityRole="header"
              className="min-w-0 flex-1 text-2xl font-semibold text-text-primary"
            >
              {data.title}
            </Text>
          </View>
          <Text className="mt-2 text-sm text-text-muted">
            {[formatActivityDate(data.date), humanizeWorkoutType(data.type)]
              .filter(Boolean)
              .join(' · ')}
          </Text>
          <HeroStatTiles stats={plannedHeroStats(data)} />
          {statusLine ? <Text className="mt-3 text-sm text-text-muted">{statusLine}</Text> : null}

          {data.complianceActionable ? (
            <View className="mt-4 flex-row gap-3">
              <View className="flex-1">
                <Button
                  label={t('Complete')}
                  onPress={onComplete}
                  loading={completeMutation.isPending}
                  disabled={busy}
                />
              </View>
              <View className="flex-1">
                <Button
                  variant="secondary"
                  label={t('Skip')}
                  onPress={onSkip}
                  loading={skipMutation.isPending}
                  disabled={busy}
                />
              </View>
            </View>
          ) : null}
          <View className="mt-3 flex-row gap-3">
            <View className="flex-1">
              <Button
                variant="secondary"
                label={t('Edit')}
                testID="planned-detail-edit"
                onPress={() => setEditorOpen(true)}
                disabled={busy}
              />
            </View>
            <View className="flex-1">
              <Button
                variant="danger"
                label={t('Delete')}
                testID="planned-detail-delete"
                onPress={onDelete}
                loading={deleteMutation.isPending}
                disabled={busy}
              />
            </View>
          </View>
          {actionError ? (
            <Text
              accessibilityLiveRegion="polite"
              className="mt-3 text-sm text-danger"
              testID="planned-detail-action-error"
            >
              {actionError}
            </Text>
          ) : null}

          {data.linkedCompleted ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('View completed activity')}
              className="mt-4 rounded-xl border border-border bg-card px-4 py-3 active:opacity-80"
              onPress={() =>
                router.push(APP_HREFS.activityDetail(data.linkedCompleted!.id) as Href)
              }
            >
              <Text className="text-xs uppercase tracking-wide text-text-muted">
                {t('Completed activity')}
              </Text>
              <Text className="mt-1 text-base font-medium text-text-body">
                {data.linkedCompleted.title}
              </Text>
              <Text className="mt-1 text-sm text-brand">{t('View activity →')}</Text>
            </Pressable>
          ) : null}

          {data.coachInstructions ? (
            <View className="mt-6">
              <Text
                accessibilityRole="header"
                className="text-xs uppercase tracking-wide text-text-muted"
              >
                {t('Coach cues')}
              </Text>
              <Text className="mt-2 text-base leading-6 text-text-body">
                {data.coachInstructions}
              </Text>
            </View>
          ) : null}

          {fuelingQuery.data ? (
            <View className="mt-6">
              <Text
                accessibilityRole="header"
                className="text-xs uppercase tracking-wide text-text-muted"
              >
                {t('Fueling prep')}
              </Text>
              <View className="mt-2 flex-row flex-wrap">
                {[
                  fuelingQuery.data.fuelStateLabel,
                  fuelingQuery.data.carbsLabel,
                  fuelingQuery.data.caloriesLabel,
                  fuelingQuery.data.strategyLabel,
                ]
                  .filter(Boolean)
                  .map((label) => (
                    <Text key={label!} className="mb-1 mr-3 text-sm text-text-body">
                      {label}
                    </Text>
                  ))}
              </View>
              {fuelingQuery.data.note ? (
                <Text className="mt-1 text-sm leading-5 text-text-muted">
                  {fuelingQuery.data.note}
                </Text>
              ) : null}
            </View>
          ) : null}

          {structureSteps.length > 0 ? (
            <View className="mt-6">
              <Text
                accessibilityRole="header"
                className="text-xs uppercase tracking-wide text-text-muted"
              >
                {data.structureIsStrength ? t('Exercises') : t('Structure')}
              </Text>
              {!data.structureIsStrength ? <StructureProfile blocks={chartBlocks} /> : null}
              {structureSteps.map((step, index) => {
                const meta = [
                  formatStepDuration(step.durationSec),
                  formatStepDistance(step.distanceMeters, distanceUnits),
                  step.intensityLabel,
                  step.cadenceLabel,
                ]
                  .filter(Boolean)
                  .join(' · ');
                const intensity = stepIntensity(step);
                const zoneIndex = step.zoneIndex ?? intensity.zoneIndex;
                const color = zoneColor(theme, zoneIndex);
                const isSectionCue = Boolean(step.isSection);
                return (
                  <View
                    key={`${step.name}-${index}`}
                    className="mt-3 flex-row items-stretch gap-3 border-b border-border pb-3"
                  >
                    {!isSectionCue ? (
                      <View className="w-1 rounded-full" style={{ backgroundColor: color }} />
                    ) : null}
                    <View className="flex-1">
                      <Text
                        className={
                          isSectionCue
                            ? 'text-xs uppercase tracking-wide text-text-muted'
                            : 'text-base text-text-body'
                        }
                      >
                        {step.name}
                      </Text>
                      {meta ? <Text className="mt-1 text-sm text-text-muted">{meta}</Text> : null}
                    </View>
                  </View>
                );
              })}
            </View>
          ) : null}

          {zoneSummary ? (
            <View className="mt-6">
              {structureSteps.length > 0 ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: zonesExpanded }}
                  accessibilityLabel={t('Zones · {channelLabel}', {
                    channelLabel: zoneSummary.channelLabel,
                  })}
                  onPress={() => setZonesExpanded((v) => !v)}
                  className="flex-row items-center justify-between py-1 active:opacity-80"
                  hitSlop={8}
                >
                  <Text className="text-xs uppercase tracking-wide text-text-muted">
                    {t('Zones · {channelLabel}', { channelLabel: zoneSummary.channelLabel })}
                  </Text>
                  <Text className="text-xs font-semibold text-brand">
                    {zonesExpanded ? t('Hide') : t('Show')}
                  </Text>
                </Pressable>
              ) : (
                <Text className="text-xs uppercase tracking-wide text-text-muted">
                  {t('Zones · {channelLabel}', { channelLabel: zoneSummary.channelLabel })}
                </Text>
              )}
              {(structureSteps.length === 0 || zonesExpanded) &&
                zoneSummary.bands.map((band, index) => {
                  const color = zoneColor(theme, zoneIndexFromBandName(band.name, index));
                  return (
                    <View
                      key={`${band.name}-${band.rangeLabel}`}
                      className="mt-3 flex-row items-center justify-between border-b border-border pb-3"
                    >
                      <View className="min-w-0 flex-1 flex-row items-center gap-2.5">
                        <View
                          className="h-3 w-3 rounded-sm"
                          style={{ backgroundColor: color }}
                          accessibilityLabel={t('{name} color', { name: band.name })}
                        />
                        <Text className="text-base text-text-body">{band.name}</Text>
                      </View>
                      <Text className="text-sm text-text-muted">{band.rangeLabel}</Text>
                    </View>
                  );
                })}
            </View>
          ) : null}

          {data.description ? (
            <Text className="mt-6 text-base leading-6 text-text-body">{data.description}</Text>
          ) : structureSteps.length === 0 && !data.coachInstructions ? (
            <Text className="mt-6 text-sm text-text-muted">
              {t('No structure summary here. Open Coach Watts for full details.')}
            </Text>
          ) : null}

          <Button
            className="mt-8"
            label={t('Discuss with Coach')}
            onPress={() => openPlannedSessionDiscuss(data)}
          />
          <Button
            variant="secondary"
            className="mt-3"
            label={t('Open in Coach Watts')}
            onPress={() => void openWeb()}
          />
        </ScrollView>
      ) : null}

      {data ? (
        <PlanSessionEditorSheet
          visible={editorOpen}
          onClose={() => setEditorOpen(false)}
          context={{
            mode: 'edit',
            plannedId: data.id,
            dateKey: localDateKey(data.date) ?? '',
            title: data.title,
            type: data.type,
            durationSec: data.durationSec,
            tss: data.tss,
            description: data.description,
          }}
        />
      ) : null}
    </>
  );
}
