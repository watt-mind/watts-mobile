import * as Linking from 'expo-linking';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Switch, Text, View } from 'react-native';

import { AppIcon } from '@/src/components/AppIcon';
import { Button } from '@/src/components/Button';
import { watchWorkouts } from '@/src/features/watch/native';
import { useAnnounce } from '@/src/hooks/useAnnounce';
import { t, tn } from '@/src/i18n';
import { hapticError, hapticLight, hapticSuccess } from '@/src/lib/haptics';
import { useThemeColors } from '@/src/theme/useThemeColors';

import {
  disableWatchWorkouts,
  enableWatchWorkouts,
  getWatchSyncState,
  subscribeWatchSync,
  syncWatchWorkouts,
  type WatchSyncState,
} from './watchSync';

function statusText({ enabled, status, count }: WatchSyncState): string | null {
  if (status === 'denied') {
    return t('Coach Watts isn’t allowed to add workouts. You can change this in Settings.');
  }
  if (!enabled) return null;
  if (status === 'syncing') return t('Updating…');
  if (status === 'failed') return t('Could not update your watch. It will try again.');
  if (status !== 'synced') return null;
  return count === 0
    ? t('No planned workouts in the next 7 days.')
    : tn(count, '{count} workout is on your watch.', '{count} workouts are on your watch.');
}

/** Switch for planned workouts in the Workout app. Nothing where the phone can't do it. */
export function AppleWatchCard() {
  const theme = useThemeColors();
  const state = useSyncExternalStore(subscribeWatchSync, getWatchSyncState, getWatchSyncState);
  const [busy, setBusy] = useState(false);
  const status = statusText(state);
  useAnnounce(state.status === 'denied' || state.status === 'failed' ? status : null);

  useEffect(() => {
    void syncWatchWorkouts();
  }, []);

  if (!watchWorkouts()) return null;

  const toggle = async (enabled: boolean) => {
    hapticLight();
    setBusy(true);
    try {
      await (enabled ? enableWatchWorkouts() : disableWatchWorkouts());
      hapticSuccess();
    } catch (error) {
      console.warn('[Watch] Switch failed', error instanceof Error ? error.message : 'error');
      hapticError();
    } finally {
      setBusy(false);
    }
  };

  return (
    <View className="mt-3 rounded-xl border border-border bg-card px-4 py-3.5">
      <View className="flex-row items-center">
        <View className="mr-3 h-5 w-5 items-center justify-center">
          <AppIcon name="watch" size={18} tintColor={theme.textMuted} />
        </View>
        <View className="min-w-0 flex-1 pr-3">
          <Text className="text-base font-medium text-text-primary">Apple Watch</Text>
          <Text className="mt-0.5 text-sm text-text-muted">
            {t('Planned workouts of the next 7 days in the Workout app')}
          </Text>
        </View>
        <Switch
          accessibilityLabel={t('Planned workouts on Apple Watch')}
          trackColor={{ false: theme.borderStrong, true: theme.brandAction }}
          thumbColor={theme.onBrand}
          value={state.enabled}
          disabled={busy || !state.ready}
          onValueChange={(enabled) => void toggle(enabled)}
        />
      </View>
      {status ? <Text className="mt-3 text-sm text-text-muted">{status}</Text> : null}
      {state.status === 'denied' ? (
        <View className="mt-3">
          <Button
            variant="secondary"
            label={t('Open Settings')}
            onPress={() => void Linking.openSettings()}
          />
        </View>
      ) : null}
    </View>
  );
}
