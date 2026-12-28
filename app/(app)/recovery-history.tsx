/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md · designed-as-app */
import { router, Stack, type Href } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, RefreshControl, Text, View } from 'react-native';

import { friendlyError } from '@/src/api/errors';
import { AnimatedPressable } from '@/src/components/AnimatedPressable';
import { AppIcon } from '@/src/components/AppIcon';
import { Button } from '@/src/components/Button';
import { ListSkeleton } from '@/src/components/Skeleton';
import {
  formatRecoveryPeriod,
  recoveryHistory,
  recoveryItemHref,
  recoveryItemTitle,
} from '@/src/features/recovery/mapRecovery';
import {
  RECOVERY_HISTORY_DAYS,
  useRecoveryContextQuery,
} from '@/src/features/recovery/useRecovery';
import { useAthleteProfileQuery } from '@/src/features/profile/useProfile';
import { useLocalToday } from '@/src/hooks/useLocalToday';
import { hapticLight } from '@/src/lib/haptics';
import { APP_HREFS } from '@/src/linking/appHrefs';
import { useThemeColors } from '@/src/theme/useThemeColors';
import { t } from '@/src/i18n';

/** Recent and running recovery events. Each opens for editing, or read-only when imported. */
export default function RecoveryHistoryScreen() {
  const theme = useThemeColors();
  const timeZone = useAthleteProfileQuery().data?.timezone;
  const today = useLocalToday(timeZone);
  const { data, isLoading, error, refetch } = useRecoveryContextQuery(RECOVERY_HISTORY_DAYS);
  const events = useMemo(() => recoveryHistory(data ?? []), [data]);

  const [manualRefreshing, setManualRefreshing] = useState(false);
  const handleRefresh = async () => {
    setManualRefreshing(true);
    try {
      await refetch();
    } finally {
      setManualRefreshing(false);
    }
  };

  return (
    <>
      <Stack.Screen options={{ title: t('Recovery events'), headerShown: true }} />
      {isLoading ? (
        <ListSkeleton />
      ) : !data ? (
        // Also offline, where the query waits: no error, no loading and no data.
        <View className="content-column flex-1 bg-surface px-6 pt-6">
          <View className="rounded-xl border border-danger/40 bg-tint-error p-4">
            <Text className="text-base text-danger">
              {friendlyError(error, t('Couldn’t load recovery events'))}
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
      ) : (
        <FlatList
          testID="recovery-history"
          className="flex-1 bg-surface"
          contentContainerClassName="content-column px-6 pb-10 pt-4"
          data={events}
          keyExtractor={(item) => item.id}
          refreshControl={
            <RefreshControl
              refreshing={manualRefreshing}
              onRefresh={() => void handleRefresh()}
              tintColor={theme.brandOnSurface}
            />
          }
          ListHeaderComponent={
            <Text className="mb-2 text-sm text-text-muted">
              {t('Events of the last {days} days. Tap one to open it.', {
                days: RECOVERY_HISTORY_DAYS,
              })}
            </Text>
          }
          ListEmptyComponent={
            <Text className="py-4 text-base text-text-body">{t('No recovery events yet.')}</Text>
          }
          ListFooterComponent={
            <Button
              className="mt-6"
              variant="secondary"
              label={t('Log recovery event')}
              onPress={() => router.push(APP_HREFS.recoveryEvent as Href)}
            />
          }
          renderItem={({ item }) => (
            <AnimatedPressable
              accessibilityRole="button"
              className="flex-row items-center gap-3 border-b border-border/80 py-3.5"
              onPress={() => {
                hapticLight();
                router.push(recoveryItemHref(item));
              }}
            >
              <View className="min-w-0 flex-1">
                <Text className="text-base font-medium text-text-primary">
                  {recoveryItemTitle(item)}
                </Text>
                <Text className="mt-0.5 text-xs text-text-muted">
                  {formatRecoveryPeriod(item, today, timeZone)}
                </Text>
                {item.description ? (
                  <Text className="mt-1 text-sm text-text-body" numberOfLines={2}>
                    {item.description}
                  </Text>
                ) : null}
              </View>
              <AppIcon name="caret-right" size={14} tintColor={theme.textMuted} />
            </AnimatedPressable>
          )}
        />
      )}
    </>
  );
}
