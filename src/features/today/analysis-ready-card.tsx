import { router, type Href } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import type { ActivityListItem } from '@/src/features/activity/types';
import {
  isAnalysisSeenSync,
  loadSeenAnalysisIds,
  markAnalysisSeen,
} from '@/src/features/today/analysisReadyStore';
import { APP_HREFS } from '@/src/linking/appHrefs';
import { t } from '@/src/i18n';

type AnalysisReadyCardProps = {
  recent: ActivityListItem[] | undefined;
};

function pickReadyActivity(recent: ActivityListItem[] | undefined): ActivityListItem | null {
  if (!recent?.length) return null;
  // Most recent first (API already returns newest-first typically).
  for (const item of recent) {
    if (item.status.kind !== 'ready') continue;
    if (isAnalysisSeenSync(item.id)) continue;
    return item;
  }
  return null;
}

export function AnalysisReadyCard({ recent }: AnalysisReadyCardProps) {
  const [ready, setReady] = useState<ActivityListItem | null>(null);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      await loadSeenAnalysisIds();
      if (cancelled) return;
      setHydrated(true);
      setReady(pickReadyActivity(recent));
    })();
    return () => {
      cancelled = true;
    };
  }, [recent]);

  if (!hydrated || !ready) return null;

  const title = ready.title.trim() || t('Workout');

  return (
    <View className="mt-6 rounded-xl border border-border bg-card/80 px-4 py-3">
      <View className="flex-row items-start justify-between gap-3">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('{title} analyzed, view', { title })}
          className="min-w-0 flex-1 active:opacity-80"
          hitSlop={8}
          onPress={() => {
            void markAnalysisSeen(ready.id);
            setReady(null);
            router.push(APP_HREFS.activityDetail(ready.id) as Href);
          }}
        >
          <Text
            accessibilityRole="header"
            className="text-xs uppercase tracking-wide text-text-muted"
          >
            {t('Analysis ready')}
          </Text>
          <Text className="mt-1 text-sm leading-5 text-text-body" numberOfLines={2}>
            {t('{title} analyzed → view', { title })}
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('Dismiss analysis ready')}
          className="px-1 py-0.5 active:opacity-70"
          hitSlop={8}
          onPress={() => {
            void markAnalysisSeen(ready.id);
            setReady(null);
          }}
        >
          <Text className="text-base text-text-muted">✕</Text>
        </Pressable>
      </View>
    </View>
  );
}
