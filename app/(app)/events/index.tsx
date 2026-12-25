/* Hallmark · genre: modern-minimal · macrostructure: Workbench · design-system: docs/DESIGN.md · designed-as-app
 * Events hub — date-tile list fingerprint (Goals use type-code tile).
 */
import { useState } from 'react';
import { router, Stack, type Href } from 'expo-router';
import { RefreshControl, ScrollView, Text, View } from 'react-native';

import { friendlyError } from '@/src/api/errors';
import { useAuth } from '@/src/auth/AuthContext';
import { AnimatedPressable } from '@/src/components/AnimatedPressable';
import { AppIcon } from '@/src/components/AppIcon';
import { OfflineBanner } from '@/src/components/OfflineBanner';
import { ListSkeleton } from '@/src/components/Skeleton';
import { openInstanceWeb } from '@/src/features/account/openInstanceWeb';
import type { CalendarEventGlance } from '@/src/features/events/types';
import { useUpcomingEventsQuery } from '@/src/features/events/useEvents';
import { useOfflineCached } from '@/src/hooks/useOfflineCached';
import { hapticLight } from '@/src/lib/haptics';
import { APP_HREFS } from '@/src/linking/appHrefs';
import { useThemeColors } from '@/src/theme/useThemeColors';
import { t } from '@/src/i18n';
import { useLargeText } from '@/src/hooks/useLargeText';

export default function UpcomingEventsListScreen() {
  const theme = useThemeColors();
  const { instanceUrl } = useAuth();
  const { data, isLoading, isError, error, refetch, dataUpdatedAt } = useUpcomingEventsQuery();
  const { showCachedOffline, lastUpdatedLabel } = useOfflineCached({
    data,
    isError,
    dataUpdatedAt,
  });

  const [manualRefreshing, setManualRefreshing] = useState(false);
  const handleRefresh = async () => {
    setManualRefreshing(true);
    try {
      await refetch();
    } finally {
      setManualRefreshing(false);
    }
  };

  const openWeb = async () => {
    hapticLight();
    await openInstanceWeb(instanceUrl, '/events');
  };

  const openCreate = () => {
    hapticLight();
    router.push(APP_HREFS.eventsNew as Href);
  };

  return (
    <>
      <Stack.Screen
        options={{
          title: t('Events'),
          headerShown: true,
          headerRight: () => (
            <AnimatedPressable
              accessibilityRole="button"
              accessibilityLabel={t('Create event')}
              hitSlop={8}
              className="px-1"
              onPress={openCreate}
            >
              <Text className="text-sm font-semibold text-brand">{t('Add')}</Text>
            </AnimatedPressable>
          ),
        }}
      />
      {isLoading && !data ? (
        <ListSkeleton />
      ) : isError && !data ? (
        <View className="content-column flex-1 bg-surface px-6 pt-6">
          <Text className="text-danger">
            {friendlyError(error, t('Failed to load upcoming events'))}
          </Text>
          <AnimatedPressable
            accessibilityRole="button"
            className="mt-4"
            hitSlop={8}
            onPress={() => void refetch()}
          >
            <Text className="text-sm font-semibold text-brand">{t('Try again')}</Text>
          </AnimatedPressable>
        </View>
      ) : (
        <ScrollView
          className="flex-1 bg-surface"
          contentContainerClassName="content-column px-6 pb-10 pt-4"
          refreshControl={
            <RefreshControl
              refreshing={manualRefreshing}
              onRefresh={() => void handleRefresh()}
              tintColor={theme.brandOnSurface}
            />
          }
        >
          <OfflineBanner visible={showCachedOffline} lastUpdatedLabel={lastUpdatedLabel} />

          {!data || data.length === 0 ? (
            <View className="pt-8">
              <Text className="text-base text-text-muted">
                {t('No upcoming race or life events.')}
              </Text>
              <AnimatedPressable
                accessibilityRole="button"
                className="mt-4"
                hitSlop={8}
                onPress={openCreate}
              >
                <Text className="text-sm font-semibold text-brand">{t('Create event')}</Text>
              </AnimatedPressable>
              {instanceUrl ? (
                <AnimatedPressable
                  accessibilityRole="link"
                  className="mt-3"
                  hitSlop={8}
                  onPress={() => void openWeb()}
                >
                  <Text className="text-sm font-semibold text-brand">
                    {t('Manage events on web')}
                  </Text>
                </AnimatedPressable>
              ) : null}
            </View>
          ) : (
            <View>
              {data.map((event) => (
                <EventListRow key={event.id} event={event} />
              ))}
              {instanceUrl ? (
                <AnimatedPressable
                  accessibilityRole="link"
                  className="mt-4"
                  hitSlop={8}
                  onPress={() => void openWeb()}
                >
                  <Text className="text-sm font-semibold text-brand">
                    {t('Manage events on web')}
                  </Text>
                </AnimatedPressable>
              ) : null}
            </View>
          )}
        </ScrollView>
      )}
    </>
  );
}

function EventListRow({ event }: { event: CalendarEventGlance }) {
  const { lineLimit } = useLargeText();
  const theme = useThemeColors();

  return (
    <AnimatedPressable
      accessibilityRole="button"
      accessibilityLabel={event.title}
      accessibilityValue={{
        text: [event.monthLabel, event.dayLabel, event.countdownLabel, event.meta]
          .filter(Boolean)
          .join(' '),
      }}
      className="mb-3 flex-row items-center gap-3 rounded-xl border border-border bg-card px-4 py-3.5"
      onPress={() => {
        hapticLight();
        router.push(APP_HREFS.eventDetail(event.id) as Href);
      }}
    >
      <View className="min-h-11 w-11 items-center justify-center rounded-lg border border-border bg-surface">
        {event.monthLabel ? (
          <Text className="text-[11px] font-bold uppercase leading-none text-text-muted">
            {event.monthLabel}
          </Text>
        ) : null}
        {event.dayLabel ? (
          <Text className="mt-0.5 text-sm font-bold leading-none text-text-primary">
            {event.dayLabel}
          </Text>
        ) : null}
      </View>
      <View className="min-w-0 flex-1">
        <Text className="text-base font-medium text-text-primary" numberOfLines={lineLimit(2)}>
          {event.title}
        </Text>
        <Text className="mt-1 text-sm text-text-muted" numberOfLines={lineLimit(2)}>
          {[event.countdownLabel, event.meta].filter(Boolean).join(' · ')}
        </Text>
      </View>
      <AppIcon name="caret-right" size={14} tintColor={theme.textMuted} />
    </AnimatedPressable>
  );
}
