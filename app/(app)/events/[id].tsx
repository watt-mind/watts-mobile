/* Hallmark · genre: modern-minimal · macrostructure: Workbench · design-system: docs/DESIGN.md · designed-as-app
 * Event detail — linked goals navigate into Goals hub.
 */
import { router, Stack, useLocalSearchParams, type Href } from 'expo-router';
import { Alert, Linking, ScrollView, Text, View } from 'react-native';

import { friendlyError } from '@/src/api/errors';
import { useAuth } from '@/src/auth/AuthContext';
import { AnimatedPressable } from '@/src/components/AnimatedPressable';
import { AppIcon } from '@/src/components/AppIcon';
import { Button } from '@/src/components/Button';
import { HeroStatTiles, type HeroStat } from '@/src/components/HeroStatTiles';
import { OfflineBanner } from '@/src/components/OfflineBanner';
import { DetailSkeleton } from '@/src/components/Skeleton';
import { openInstanceWeb } from '@/src/features/account/openInstanceWeb';
import { formatClimbElevationM, formatStepDistance } from '@/src/features/activity/mapActivity';
import { eventWebPath } from '@/src/features/events/mapEvents';
import type { EventDetail } from '@/src/features/events/types';
import { useEventDetailQuery } from '@/src/features/events/useEvents';
import { normalizeWebsiteUrl } from '@/src/features/events/websiteUrl';
import { goalStatusLabel } from '@/src/features/goals/mapGoals';
import type { DistanceUnits } from '@/src/features/profile/types';
import { useAthleteProfileQuery } from '@/src/features/profile/useProfile';
import { useOfflineCached } from '@/src/hooks/useOfflineCached';
import { hapticLight } from '@/src/lib/haptics';
import { APP_HREFS } from '@/src/linking/appHrefs';
import { useThemeColors } from '@/src/theme/useThemeColors';
import { t } from '@/src/i18n';

function detailStats(data: EventDetail, units: DistanceUnits): HeroStat[] {
  const stats: HeroStat[] = [];
  if (data.distanceKm != null) {
    stats.push({
      label: t('Distance'),
      value: formatStepDistance(data.distanceKm * 1000, units) ?? '',
    });
  }
  if (data.elevationM != null) {
    stats.push({ label: t('Elevation'), value: formatClimbElevationM(data.elevationM, units) });
  }
  if (data.locationLabel) {
    stats.push({ label: t('Location'), value: data.locationLabel });
  }
  return stats.slice(0, 3);
}

export default function EventDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const theme = useThemeColors();
  const { instanceUrl } = useAuth();
  const { data, isLoading, isError, error, refetch, dataUpdatedAt } = useEventDetailQuery(id);
  const distanceUnits = useAthleteProfileQuery().data?.distanceUnits ?? 'Kilometers';
  const { showCachedOffline, lastUpdatedLabel } = useOfflineCached({
    data,
    isError,
    dataUpdatedAt,
  });

  const openWeb = async () => {
    if (!id) return;
    await openInstanceWeb(instanceUrl, eventWebPath(id));
  };

  const openWebsite = async () => {
    const url = normalizeWebsiteUrl(data?.websiteUrl);
    if (!url) return;
    try {
      await Linking.openURL(url);
    } catch {
      Alert.alert(t('Could not open website'), t('Visit {url} in your browser.', { url }));
    }
  };

  return (
    <>
      <Stack.Screen options={{ title: t('Event'), headerShown: true }} />
      {isLoading && !data ? (
        <DetailSkeleton />
      ) : isError && !data ? (
        <View className="content-column flex-1 bg-surface px-6 pt-6">
          <Text className="text-danger">{friendlyError(error, t('Failed to load event'))}</Text>
          <AnimatedPressable
            accessibilityRole="button"
            className="mt-4"
            hitSlop={8}
            onPress={() => void refetch()}
          >
            <Text className="text-sm font-semibold text-brand">{t('Try again')}</Text>
          </AnimatedPressable>
        </View>
      ) : data ? (
        <ScrollView
          className="flex-1 bg-surface"
          contentContainerClassName="content-column px-6 pb-10 pt-4"
        >
          <OfflineBanner visible={showCachedOffline} lastUpdatedLabel={lastUpdatedLabel} />

          {data.dateLabel ? (
            <Text className="text-xs font-semibold uppercase tracking-widest text-text-muted">
              {data.dateLabel}
            </Text>
          ) : null}

          <Text accessibilityRole="header" className="mt-2 text-2xl font-bold text-text-primary">
            {data.title}
          </Text>

          <View className="mt-2 flex-row flex-wrap items-center gap-2">
            {data.typeLine ? (
              <Text className="text-sm text-text-muted">{data.typeLine}</Text>
            ) : null}
            {data.priority ? (
              <View className="rounded-md border border-border bg-card px-2 py-0.5">
                <Text className="text-xs font-semibold uppercase text-text-body">
                  {t('Priority {priority}', { priority: data.priority })}
                </Text>
              </View>
            ) : null}
            {data.countdownLabel ? (
              <Text className="text-sm font-semibold text-brand">{data.countdownLabel}</Text>
            ) : null}
          </View>

          <HeroStatTiles stats={detailStats(data, distanceUnits)} />

          {data.startTime ? (
            <View className="mt-6">
              <Text className="text-xs font-semibold uppercase tracking-widest text-text-muted">
                {t('Start time')}
              </Text>
              <Text className="mt-2 text-base text-text-body">{data.startTime}</Text>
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

          {data.goals.length > 0 ? (
            <View className="mt-6">
              <Text
                accessibilityRole="header"
                className="mb-2 text-xs font-semibold uppercase tracking-widest text-text-muted"
              >
                {t('Linked goals')}
              </Text>
              {data.goals.map((goal) => {
                const meta = [goalStatusLabel(goal.status), goal.targetDateLabel]
                  .filter(Boolean)
                  .join(' · ');
                return (
                  <AnimatedPressable
                    key={goal.id}
                    accessibilityRole="button"
                    accessibilityLabel={goal.title}
                    accessibilityValue={{ text: meta }}
                    className="flex-row items-center gap-3 border-b border-border/80 py-3"
                    onPress={() => {
                      hapticLight();
                      router.push(APP_HREFS.goalDetail(goal.id) as Href);
                    }}
                  >
                    <View className="min-w-0 flex-1">
                      <Text className="text-base font-medium text-text-primary">{goal.title}</Text>
                      {meta ? <Text className="mt-1 text-sm text-text-muted">{meta}</Text> : null}
                    </View>
                    <AppIcon name="caret-right" size={14} tintColor={theme.textMuted} />
                  </AnimatedPressable>
                );
              })}
            </View>
          ) : null}

          <View className="mt-8 gap-3">
            {data.websiteUrl ? (
              <Button
                label={t('Open website')}
                variant="secondary"
                onPress={() => void openWebsite()}
              />
            ) : null}
            <Button label={t('Manage on web')} variant="secondary" onPress={() => void openWeb()} />
          </View>
        </ScrollView>
      ) : null}
    </>
  );
}
