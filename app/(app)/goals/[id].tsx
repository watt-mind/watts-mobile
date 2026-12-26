/* Hallmark · genre: modern-minimal · macrostructure: Workbench · design-system: docs/DESIGN.md · designed-as-app
 * Goal detail — Event-style hairline fields + progress tiles.
 */
import { router, Stack, useLocalSearchParams, type Href } from 'expo-router';
import { ScrollView, Text, View } from 'react-native';

import { friendlyError } from '@/src/api/errors';
import { useAuth } from '@/src/auth/AuthContext';
import { AnimatedPressable } from '@/src/components/AnimatedPressable';
import { AppIcon } from '@/src/components/AppIcon';
import { Button } from '@/src/components/Button';
import { HeroStatTiles, type HeroStat } from '@/src/components/HeroStatTiles';
import { OfflineBanner } from '@/src/components/OfflineBanner';
import { DetailSkeleton } from '@/src/components/Skeleton';
import { openInstanceWeb } from '@/src/features/account/openInstanceWeb';
import {
  formatGoalValue,
  goalMetricLabel,
  STORED_GOAL_UNITS,
  type GoalUnits,
} from '@/src/features/goals/eventGoalWizardModel';
import { goalsWebPath } from '@/src/features/goals/mapGoals';
import type { GoalDetail } from '@/src/features/goals/types';
import { useGoalDetailQuery } from '@/src/features/goals/useGoals';
import { useAthleteProfileQuery } from '@/src/features/profile/useProfile';
import { useOfflineCached } from '@/src/hooks/useOfflineCached';
import { hapticLight } from '@/src/lib/haptics';
import { APP_HREFS } from '@/src/linking/appHrefs';
import { useThemeColors } from '@/src/theme/useThemeColors';
import { t } from '@/src/i18n';

function progressStats(data: GoalDetail, units: GoalUnits): HeroStat[] {
  const stats: HeroStat[] = [];
  if (data.startValue != null) {
    stats.push({ label: t('Start'), value: formatGoalValue(data.startValue, data, units) });
  }
  if (data.currentValue != null) {
    stats.push({ label: t('Current'), value: formatGoalValue(data.currentValue, data, units) });
  }
  if (data.targetValue != null) {
    stats.push({ label: t('Target'), value: formatGoalValue(data.targetValue, data, units) });
  }
  return stats.slice(0, 3);
}

export default function GoalDetailScreen() {
  const params = useLocalSearchParams<{ id: string | string[] }>();
  const goalId = Array.isArray(params.id) ? params.id[0] : params.id;
  const theme = useThemeColors();
  const { instanceUrl } = useAuth();
  const { data, isPending, isError, error, refetch, dataUpdatedAt, isFetching, isFetched } =
    useGoalDetailQuery(goalId);
  const units = useAthleteProfileQuery().data ?? STORED_GOAL_UNITS;
  const metricLabel = data && (data.metric ? goalMetricLabel(data, units) : null);
  const { showCachedOffline, lastUpdatedLabel } = useOfflineCached({
    data,
    isError,
    dataUpdatedAt,
  });

  const openWeb = async () => {
    await openInstanceWeb(instanceUrl, goalsWebPath());
  };

  const showSkeleton = Boolean(goalId) && (isPending || isFetching) && !data && !isError;
  const showMissing =
    !goalId || (Boolean(goalId) && isFetched && !isFetching && !isPending && !isError && !data);

  return (
    <>
      <Stack.Screen options={{ title: t('Goal'), headerShown: true }} />
      {showSkeleton ? (
        <DetailSkeleton />
      ) : isError && !data ? (
        <View className="content-column flex-1 bg-surface px-6 pt-6">
          <Text className="text-danger">{friendlyError(error, t('Failed to load goal'))}</Text>
          <AnimatedPressable
            accessibilityRole="button"
            className="mt-4"
            hitSlop={8}
            onPress={() => void refetch()}
          >
            <Text className="text-sm font-semibold text-brand">{t('Try again')}</Text>
          </AnimatedPressable>
        </View>
      ) : showMissing ? (
        <View className="content-column flex-1 bg-surface px-6 pt-6">
          <Text className="text-base text-text-muted">{t('This goal was not found.')}</Text>
          <AnimatedPressable
            accessibilityRole="button"
            className="mt-4"
            hitSlop={8}
            onPress={() => router.replace(APP_HREFS.goalsList as Href)}
          >
            <Text className="text-sm font-semibold text-brand">{t('Back to Goals')}</Text>
          </AnimatedPressable>
        </View>
      ) : data ? (
        <ScrollView
          className="flex-1 bg-surface"
          contentContainerClassName="content-column px-6 pb-10 pt-4"
        >
          <OfflineBanner visible={showCachedOffline} lastUpdatedLabel={lastUpdatedLabel} />

          <Text className="text-xs font-semibold uppercase tracking-widest text-text-muted">
            {data.typeLabel}
          </Text>
          <Text accessibilityRole="header" className="mt-2 text-2xl font-bold text-text-primary">
            {data.title}
          </Text>

          <View className="mt-2 flex-row flex-wrap items-center gap-2">
            {data.statusLabel ? (
              <Text className="text-sm text-text-muted">{data.statusLabel}</Text>
            ) : null}
            {data.priorityLabel ? (
              <View className="rounded-md border border-border bg-card px-2 py-0.5">
                <Text className="text-xs font-semibold uppercase text-text-body">
                  {t('Priority {priorityLabel}', { priorityLabel: data.priorityLabel })}
                </Text>
              </View>
            ) : null}
          </View>

          <HeroStatTiles stats={progressStats(data, units)} />

          {data.targetDateLabel ? (
            <View className="mt-6">
              <Text className="text-xs font-semibold uppercase tracking-widest text-text-muted">
                {t('Target date')}
              </Text>
              <Text className="mt-2 text-base text-text-body">{data.targetDateLabel}</Text>
            </View>
          ) : null}

          {metricLabel ? (
            <View className="mt-6">
              <Text className="text-xs font-semibold uppercase tracking-widest text-text-muted">
                {t('Metric')}
              </Text>
              <Text className="mt-2 text-base text-text-body">{metricLabel}</Text>
            </View>
          ) : null}

          {data.description ? (
            <View className="mt-6">
              <Text className="text-xs font-semibold uppercase tracking-widest text-text-muted">
                {t('Description')}
              </Text>
              <Text className="mt-2 text-base leading-6 text-text-body">{data.description}</Text>
            </View>
          ) : null}

          {data.linkedEvents.length > 0 ? (
            <View className="mt-6">
              <Text
                accessibilityRole="header"
                className="mb-2 text-xs font-semibold uppercase tracking-widest text-text-muted"
              >
                {t('Linked events')}
              </Text>
              {data.linkedEvents.map((event) => (
                <AnimatedPressable
                  key={event.id}
                  accessibilityRole="button"
                  accessibilityLabel={event.title}
                  accessibilityValue={{ text: event.dateLabel ?? undefined }}
                  className="flex-row items-center gap-3 border-b border-border/80 py-3"
                  onPress={() => {
                    hapticLight();
                    router.push(APP_HREFS.eventDetail(event.id) as Href);
                  }}
                >
                  <View className="min-w-0 flex-1">
                    <Text className="text-base font-medium text-text-primary">{event.title}</Text>
                    {event.dateLabel ? (
                      <Text className="mt-1 text-sm text-text-muted">{event.dateLabel}</Text>
                    ) : null}
                  </View>
                  <AppIcon name="caret-right" size={14} tintColor={theme.textMuted} />
                </AnimatedPressable>
              ))}
            </View>
          ) : null}

          <Button
            className="mt-8"
            label={t('Manage on web')}
            variant="secondary"
            onPress={() => void openWeb()}
          />
        </ScrollView>
      ) : null}
    </>
  );
}
