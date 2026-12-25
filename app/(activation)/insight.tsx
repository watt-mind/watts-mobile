/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md · designed-as-app */
import { useAnnounce } from '@/src/hooks/useAnnounce';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { friendlyError } from '@/src/api/errors';
import { getAuthSessionGeneration, isAuthSessionCurrent } from '@/src/auth/authSessionGeneration';
import { Button } from '@/src/components/Button';
import { Skeleton } from '@/src/components/Skeleton';
import { trackActivationEvent } from '@/src/features/activation/analytics';
import { markFirstInsightViewed } from '@/src/features/activation/api';
import { useAdvanceActivationStatus } from '@/src/features/activation/useActivationStatus';
import { fetchUpcomingPlanned } from '@/src/features/plans/api';
import { formatDayChipLabel } from '@/src/features/plans/formatPlanCopy';
import type { PlannedWorkoutPreview } from '@/src/features/plans/types';
import { localDateKey } from '@/src/lib/date';
import { t } from '@/src/i18n';

export default function ActivationInsightScreen() {
  const router = useRouter();
  const advance = useAdvanceActivationStatus();
  const [items, setItems] = useState<PlannedWorkoutPreview[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useAnnounce(error);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const list = await fetchUpcomingPlanned(8);
        if (!cancelled) setItems(list);
      } catch {
        // The plan is a preview here; the athlete can continue without it.
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const onContinue = async () => {
    setError(null);
    setBusy(true);
    const session = getAuthSessionGeneration();
    try {
      await markFirstInsightViewed();
      if (!isAuthSessionCurrent(session)) return;
      trackActivationEvent('activation_insight_viewed');
      trackActivationEvent('activation_soft_activated');
      await advance({ mobileActivationStep: 'connect', softActivated: true });
      router.replace('/(activation)/connect');
    } catch (err) {
      setError(friendlyError(err, t('Could not continue')));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-surface" edges={['bottom']}>
      <ScrollView contentContainerClassName="content-column px-6 pb-10 pt-2">
        <Text accessibilityRole="header" className="text-2xl font-semibold text-text-primary">
          {t('Here’s your coaching start')}
        </Text>
        <Text className="mt-2 text-base text-text-muted">
          {t(
            'Your plan is active. Daily recommendations get sharper after you connect Health Sync or a wearable — you can do that next.',
          )}
        </Text>

        {loading ? (
          <View className="mt-6 gap-2">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-16 rounded-xl" />
            <Skeleton className="h-16 rounded-xl" />
            <Skeleton className="h-16 rounded-xl" />
          </View>
        ) : (
          <View className="mt-6 gap-2">
            <Text
              accessibilityRole="header"
              className="text-sm font-medium uppercase tracking-wide text-text-muted"
            >
              {t('Coming up')}
            </Text>
            {items.length === 0 ? (
              <Text className="text-sm text-text-muted">
                {t('Planned sessions will show on Today once the plan finishes materializing.')}
              </Text>
            ) : (
              items.slice(0, 5).map((w, i) => (
                <View key={w.id ?? `${i}`} className="rounded-xl border border-border bg-card p-3">
                  <Text className="text-base text-text-primary">
                    {w.title || w.type || t('Session')}
                  </Text>
                  {w.date ? (
                    <Text className="mt-1 text-sm text-text-muted">
                      {formatDayChipLabel(localDateKey(w.date) ?? '')}
                    </Text>
                  ) : null}
                </View>
              ))
            )}
          </View>
        )}

        {error ? (
          <Text accessibilityLiveRegion="polite" className="mt-4 text-sm text-danger">
            {error}
          </Text>
        ) : null}

        <Button
          className="mt-8"
          label={t('Continue')}
          loading={busy}
          onPress={() => void onContinue()}
        />
      </ScrollView>
    </SafeAreaView>
  );
}
