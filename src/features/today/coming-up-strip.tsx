/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md · designed-as-app */
import { router, type Href } from 'expo-router';
import { useMemo } from 'react';
import { Pressable, Text, View } from 'react-native';
import { SectionHeader } from '@/src/components/SectionHeader';

import { StructureProfile } from '@/src/features/activity/charts/StructureProfile';
import {
  formatActivityDate,
  formatDuration,
  isPlannedSettled,
} from '@/src/features/activity/mapActivity';
import { SportIcon } from '@/src/components/SportIcon';
import { humanizeWorkoutType } from '@/src/lib/humanizeWorkoutType';
import type { PlannedListItem } from '@/src/features/activity/types';
import { useUpcomingPlannedQuery } from '@/src/features/activity/useActivity';
import { useAthleteToday } from '@/src/features/profile/useAthleteToday';
import { localDateKey } from '@/src/lib/date';
import { APP_HREFS } from '@/src/linking/appHrefs';
import { t } from '@/src/i18n';
import { useLargeText } from '@/src/hooks/useLargeText';

const TEASER_LIMIT = 3;

type ComingUpStripProps = {
  /** Planned workout already shown in Today’s hero — omit from the teaser. */
  excludePlannedId?: string | null;
};

function isOnOrAfter(today: string, date: string | null): boolean {
  const key = localDateKey(date);
  return key != null && key >= today;
}

export function ComingUpStrip({ excludePlannedId }: ComingUpStripProps) {
  const { data, isError } = useUpcomingPlannedQuery();
  const today = useAthleteToday();

  const rows = useMemo(
    () =>
      (data ?? [])
        .filter((item) => isOnOrAfter(today, item.date) && !isPlannedSettled(item))
        .filter((item) => !excludePlannedId || item.id !== excludePlannedId)
        .slice(0, TEASER_LIMIT),
    [data, excludePlannedId, today],
  );

  if (isError) return null;

  return (
    <View className="mt-8">
      <View className="flex-row items-baseline justify-between">
        <SectionHeader title={t('Coming up')} />
        <Pressable
          accessibilityRole="button"
          className="py-1 active:opacity-70"
          hitSlop={8}
          onPress={() => router.push(APP_HREFS.upcoming as Href)}
        >
          <Text className="text-sm font-semibold text-brand">{t('See all')}</Text>
        </Pressable>
      </View>

      {rows.length === 0 ? (
        <Text className="mt-3 text-sm text-text-muted">{t('No upcoming planned workouts.')}</Text>
      ) : (
        <View className="mt-2">
          {rows.map((item) => (
            <ComingUpRow key={item.id} item={item} />
          ))}
        </View>
      )}
    </View>
  );
}

function ComingUpRow({ item }: { item: PlannedListItem }) {
  const { lineLimit } = useLargeText();
  const meta = [
    formatActivityDate(item.date),
    humanizeWorkoutType(item.type),
    formatDuration(item.durationSec),
  ]
    .filter(Boolean)
    .join(' · ');
  const chartBlocks = item.structureChartBlocks;

  return (
    <Pressable
      accessibilityRole="button"
      className="flex-row items-center gap-3 border-b border-border/80 py-3 active:opacity-80"
      onPress={() => router.push(APP_HREFS.plannedDetail(item.id) as Href)}
    >
      <SportIcon type={item.type} size={32} />
      <View className="min-w-0 flex-1">
        <Text className="text-base font-medium text-text-primary" numberOfLines={lineLimit(2)}>
          {item.title}
        </Text>
        {meta ? <Text className="mt-1 text-sm text-text-muted">{meta}</Text> : null}
        {chartBlocks && chartBlocks.length >= 2 ? (
          <StructureProfile blocks={chartBlocks} compact />
        ) : null}
      </View>
      <Text className="text-text-muted">›</Text>
    </Pressable>
  );
}
