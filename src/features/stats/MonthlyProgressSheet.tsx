/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md · designed-as-app */
import { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Spinner } from '@/src/components/Spinner';
import { friendlyError } from '@/src/api/errors';
import { useAuth } from '@/src/auth/AuthContext';
import { LineSeriesChart } from '@/src/features/activity/charts/LineSeriesChart';
import { openInstanceWeb } from '@/src/features/account/openInstanceWeb';
import { useAthleteProfileQuery } from '@/src/features/profile/useProfile';
import { PAGE_SHEET_EDGES } from '@/src/lib/pageSheetEdges';

import {
  dashboardWebPath,
  formatDeltaPercent,
  formatMetricValue,
  formatSportLabel,
  mapMonthlyChartSeries,
  summarizeMonthlyProgress,
} from './mapMonthlyComparison';
import { monthlyMetricLabel } from './monthlyProgressPreference';
import type { MonthlyMetric, MonthlyViewMode } from './types';
import { useMonthlyComparisonQuery, useWorkoutSportsQuery } from './useMonthlyProgress';
import { useMonthlyProgressMetric } from './useMonthlyProgressPreference';
import { t } from '@/src/i18n';

const METRICS: MonthlyMetric[] = ['tss', 'duration', 'distance', 'elevation', 'count'];

export function MonthlyProgressSheet({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const { instanceUrl } = useAuth();
  const { metric, setMetric } = useMonthlyProgressMetric();
  const [sport, setSport] = useState('all');
  const [viewMode, setViewMode] = useState<MonthlyViewMode>('cumulative');

  const query = useMonthlyComparisonQuery(sport, visible);
  const sportsQuery = useWorkoutSportsQuery(visible);
  const profileQuery = useAthleteProfileQuery();
  const distanceUnits = profileQuery.data?.distanceUnits ?? 'Kilometers';

  const summary = query.data ? summarizeMonthlyProgress(query.data, metric, distanceUnits) : null;
  const chart = query.data
    ? mapMonthlyChartSeries(query.data, metric, viewMode, distanceUnits)
    : null;

  const sportOptions = useMemo(() => {
    const list = sportsQuery.data || [];
    return ['all', ...list];
  }, [sportsQuery.data]);

  const deltaClass =
    summary && summary.percentDiff > 0
      ? 'text-success'
      : summary && summary.percentDiff < 0
        ? 'text-modify'
        : 'text-text-muted';

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <SafeAreaView className="flex-1 bg-surface" edges={PAGE_SHEET_EDGES}>
        <View className="flex-row items-start justify-between border-b border-border px-5 py-4">
          <View className="min-w-0 flex-1 pr-3">
            <Text accessibilityRole="header" className="text-xl font-semibold text-text-primary">
              {t('Monthly Progress')}
            </Text>
            <Text className="mt-1 text-sm text-text-muted">{t('This month vs last month.')}</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={onClose}
            className="active:opacity-70"
            hitSlop={8}
          >
            <Text className="text-sm font-semibold text-brand">{t('Done')}</Text>
          </Pressable>
        </View>

        <ScrollView className="flex-1" contentContainerClassName="px-5 pb-10 pt-5">
          <Text
            accessibilityRole="header"
            className="text-xs uppercase tracking-wide text-text-muted"
          >
            {t('Metric')}
          </Text>
          <View className="mt-2 flex-row flex-wrap gap-2">
            {METRICS.map((key) => {
              const selected = key === metric;
              return (
                <Pressable
                  key={key}
                  onPress={() => void setMetric(key)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: metric === key, checked: metric === key }}
                  className={`rounded-full px-3 py-1.5 ${
                    selected ? 'bg-brand-action' : 'border border-border-strong bg-card'
                  }`}
                >
                  <Text
                    className={`text-xs font-semibold ${selected ? 'text-on-brand' : 'text-text-body'}`}
                  >
                    {monthlyMetricLabel(key)}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Text
            accessibilityRole="header"
            className="mt-5 text-xs uppercase tracking-wide text-text-muted"
          >
            {t('Sport')}
          </Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} className="mt-2">
            <View className="flex-row gap-2 pr-4">
              {sportOptions.map((value) => {
                const selected = value === sport;
                const label = value === 'all' ? t('All sports') : formatSportLabel(value);
                return (
                  <Pressable
                    key={value}
                    onPress={() => setSport(value)}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: sport === value, checked: sport === value }}
                    className={`rounded-full px-3 py-1.5 ${
                      selected ? 'bg-brand-action' : 'border border-border-strong bg-card'
                    }`}
                  >
                    <Text
                      className={`text-xs font-semibold ${
                        selected ? 'text-on-brand' : 'text-text-body'
                      }`}
                    >
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </ScrollView>

          <Text
            accessibilityRole="header"
            className="mt-5 text-xs uppercase tracking-wide text-text-muted"
          >
            {t('View')}
          </Text>
          <View className="mt-2 flex-row gap-2">
            {(
              [
                ['cumulative', t('Cumulative')],
                ['daily', t('Daily')],
              ] as const
            ).map(([key, label]) => {
              const selected = viewMode === key;
              return (
                <Pressable
                  key={key}
                  onPress={() => setViewMode(key)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: viewMode === key, checked: viewMode === key }}
                  className={`rounded-full px-3 py-1.5 ${
                    selected ? 'bg-brand-action' : 'border border-border-strong bg-card'
                  }`}
                >
                  <Text
                    className={`text-xs font-semibold ${selected ? 'text-on-brand' : 'text-text-body'}`}
                  >
                    {label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {query.isLoading && !query.data ? (
            <Spinner className="mt-10" />
          ) : query.isError ? (
            <Text className="mt-6 text-sm text-danger">
              {friendlyError(query.error, t('Could not load monthly progress'))}
            </Text>
          ) : chart && summary && query.data ? (
            <>
              <View className="mt-6">
                <LineSeriesChart
                  series={chart.series}
                  durationSec={chart.durationSec}
                  xUnit="days"
                  height={200}
                  startXLabel="1"
                  endXLabel={String(chart.endDay)}
                />
              </View>
              <View className="mt-4 flex-row flex-wrap items-center gap-x-4 gap-y-2">
                <Text className="text-xs text-text-muted">
                  {query.data.currentMonthName}:{' '}
                  <Text className="font-semibold text-text-primary">
                    {summary.formattedCurrent}
                  </Text>
                </Text>
                <Text className="text-xs text-text-muted">
                  {query.data.lastMonthName}:{' '}
                  <Text className="font-semibold text-text-primary">{summary.formattedLast}</Text>
                </Text>
                <Text className={`text-xs font-semibold ${deltaClass}`}>
                  {t('Delta {deltaPercent}', {
                    deltaPercent: formatDeltaPercent(summary.percentDiff),
                  })}
                </Text>
              </View>
              <Text className="mt-2 text-[11px] text-text-muted">
                {t(
                  'Totals use month-to-date through day {todayDay} ({metricValue} vs last month same day).',
                  {
                    todayDay: query.data.todayDay,
                    metricValue: formatMetricValue(summary.currentTotal, metric, distanceUnits),
                  },
                )}
              </Text>
            </>
          ) : null}

          <Pressable
            accessibilityRole="link"
            className="mt-8 active:opacity-70"
            onPress={() => void openInstanceWeb(instanceUrl, dashboardWebPath())}
          >
            <Text className="text-sm font-semibold text-brand">{t('Open dashboard')}</Text>
          </Pressable>
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}
