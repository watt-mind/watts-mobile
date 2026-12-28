import { useMemo } from 'react';
import { Pressable, Text, View } from 'react-native';
import { SectionHeader } from '@/src/components/SectionHeader';

import {
  useActivityGlancePlannedQuery,
  useActivityGlanceWorkoutsQuery,
} from '@/src/features/activity/useActivity';
import { useLocalToday } from '@/src/hooks/useLocalToday';
import { localDateFromYmd, weekRangeContaining } from '@/src/lib/date';
import { resolveWeekGlanceStripState, shortWeekdayNames } from '@/src/features/today/weekGlance';
import { t } from '@/src/i18n';

/**
 * Weekly totals come from the date-ranged glance query (pages up to 200 workouts in
 * the Mon–Sun window), not the fixed 10-item recent list — a multi-sport athlete blows
 * through 10 sessions in ~3 days and the week would silently under-report (CW-489).
 */
export function WeekGlanceStrip({ timeZone }: { timeZone?: string | null }) {
  const today = useLocalToday(timeZone);
  const range = useMemo(() => weekRangeContaining(localDateFromYmd(today)), [today]);
  const workoutsQuery = useActivityGlanceWorkoutsQuery(range.start, range.end, { timeZone });
  const plannedQuery = useActivityGlancePlannedQuery(range.start, range.end);

  const state = resolveWeekGlanceStripState({
    timeZone,
    workouts: workoutsQuery.data,
    planned: plannedQuery.data,
    workoutsPending: workoutsQuery.isPending,
    plannedFailed: plannedQuery.isError,
  });

  if (state.status === 'loading') {
    // The key gives the loaded week new views. Without it the placeholder's gray background and
    // fixed height stay on the row of days.
    return (
      <View key="loading" className="mt-8">
        <SectionHeader title={t('This week')} />
        <View className="mt-2 h-4 w-40 animate-pulse rounded bg-border" />
        <View className="mt-3 h-8 animate-pulse rounded bg-border/60" />
      </View>
    );
  }

  if (state.status === 'error')
    return (
      <View className="mt-8">
        <SectionHeader title={t('This week')} />
        <Text className="text-sm text-text-muted">{t('Could not load workouts')}</Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            void workoutsQuery.refetch();
            void plannedQuery.refetch();
          }}
        >
          <Text className="py-2 text-brand">{t('Retry')}</Text>
        </Pressable>
      </View>
    );
  const glance = state.glance;
  const dayNames = shortWeekdayNames(glance.days.map((day) => day.weekday));

  return (
    <View className="mt-8">
      <SectionHeader title={t('This week')} />
      <Text className="mt-2 text-sm text-text-body">
        {glance.summaryLine.replace(/^This week:\s*/, '')}
      </Text>
      <View className="mt-3 flex-row items-end justify-between gap-1">
        {glance.days.map((day, index) => {
          const barH = Math.max(4, Math.round(day.height * 28));
          const fill = day.hasDone ? 'bg-brand' : day.hasPlanned ? 'bg-border-strong' : 'bg-border';
          return (
            <View
              key={day.dateKey}
              className="flex-1 items-center"
              accessible
              accessibilityLabel={`${day.weekday}${day.hasDone ? t(', completed') : day.hasPlanned ? t(', planned') : ''}`}
            >
              <View className="h-8 w-full items-center justify-end">
                <View className={`w-2 rounded-sm ${fill}`} style={{ height: barH }} />
              </View>
              <Text className="mt-1 text-[11px] text-text-muted">{dayNames[index]}</Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}
