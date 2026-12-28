import { router, type Href } from 'expo-router';

import { Pressable, Text, View } from 'react-native';
import { SectionHeader } from '@/src/components/SectionHeader';

import { formatCompletedDate, formatDuration } from '@/src/features/activity/mapActivity';
import { useAthleteProfileQuery } from '@/src/features/profile/useProfile';
import { buildComplianceIndex, type ComplianceMark } from '@/src/features/activity/compliance';
import { ComplianceMarkView } from '@/src/features/activity/ComplianceMark';
import { SportIcon } from '@/src/components/SportIcon';
import type { ActivityListItem } from '@/src/features/activity/types';
import { humanizeWorkoutType } from '@/src/lib/humanizeWorkoutType';
import { useRecentActivityQuery, useRecentPlannedQuery } from '@/src/features/activity/useActivity';
import { APP_HREFS } from '@/src/linking/appHrefs';
import { t } from '@/src/i18n';
import { useLargeText } from '@/src/hooks/useLargeText';

const TEASER_LIMIT = 2;

export function RecentlyTeaser() {
  const { data, isError } = useRecentActivityQuery();
  const planned = useRecentPlannedQuery();

  const timeZone = useAthleteProfileQuery().data?.timezone;
  const compliance = buildComplianceIndex(data, planned.data, new Date(), timeZone);

  if (isError) return null;

  const rows = (data ?? []).slice(0, TEASER_LIMIT);

  return (
    <View className="mt-8">
      <View className="flex-row items-baseline justify-between">
        <SectionHeader title={t('Recently')} />
        <Pressable
          accessibilityRole="button"
          className="py-1 active:opacity-70"
          hitSlop={8}
          onPress={() => router.push(APP_HREFS.activityList as Href)}
        >
          <Text className="text-sm font-semibold text-brand">{t('See all')}</Text>
        </Pressable>
      </View>

      {rows.length === 0 ? (
        <Text className="mt-3 text-sm text-text-muted">{t('No recent workouts yet.')}</Text>
      ) : (
        <View className="mt-2">
          {rows.map((item) => (
            <RecentRow
              key={item.id}
              item={item}
              timeZone={timeZone}
              mark={compliance.forActivity.get(item.id)}
            />
          ))}
        </View>
      )}
    </View>
  );
}

function RecentRow({
  item,
  mark,
  timeZone,
}: {
  item: ActivityListItem;
  timeZone?: string | null;
  mark: ComplianceMark | undefined;
}) {
  const { lineLimit } = useLargeText();
  const meta = [
    formatCompletedDate(item.date, timeZone),
    humanizeWorkoutType(item.type),
    formatDuration(item.durationSec),
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <Pressable
      accessibilityRole="button"
      className="flex-row items-center gap-3 border-b border-border/80 py-3 active:opacity-80"
      onPress={() => router.push(APP_HREFS.activityDetail(item.id) as Href)}
    >
      <SportIcon type={item.type} size={32} />
      <View className="min-w-0 flex-1">
        <View className="flex-row items-start justify-between gap-3">
          <View className="min-w-0 flex-1 flex-row items-center">
            <Text
              className="shrink text-base font-medium text-text-primary"
              numberOfLines={lineLimit(2)}
            >
              {item.title}
            </Text>
            <ComplianceMarkView mark={mark} />
          </View>
          <Text className="text-xs text-text-muted">{item.status.label}</Text>
        </View>
        {meta ? <Text className="mt-1 text-sm text-text-muted">{meta}</Text> : null}
      </View>
    </Pressable>
  );
}
