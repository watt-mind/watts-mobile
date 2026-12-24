/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md · designed-as-app */
import { useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { friendlyError } from '@/src/api/errors';
import { useAuth } from '@/src/auth/AuthContext';
import { Skeleton } from '@/src/components/Skeleton';
import { LineSeriesChart } from '@/src/features/activity/charts/LineSeriesChart';

import { formStatusTextClass, mapPmcChartSeries, performanceWebPath, roundLoad } from './mapPmc';
import type { PmcPeriodDays } from './types';
import { usePmcQuery } from './usePmc';
import { openInstanceWeb } from '@/src/features/account/openInstanceWeb';
import { PAGE_SHEET_EDGES } from '@/src/lib/pageSheetEdges';
import { t } from '@/src/i18n';

const PERIODS: PmcPeriodDays[] = [30, 60, 90];

export function TrainingLoadSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { instanceUrl } = useAuth();
  const [days, setDays] = useState<PmcPeriodDays>(90);
  const query = usePmcQuery(days, visible);

  const openWeb = async () => {
    await openInstanceWeb(instanceUrl, performanceWebPath());
  };

  const chart = query.data ? mapPmcChartSeries(query.data.data) : null;
  const summary = query.data?.summary;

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
              {t('Training Load & Form')}
            </Text>
            <Text className="mt-1 text-sm text-text-muted">
              {t('Fitness (CTL), Fatigue (ATL), and Form (TSB) over the selected period.')}
            </Text>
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
          <View className="flex-row gap-2">
            {PERIODS.map((period) => {
              const selected = period === days;
              return (
                <Pressable
                  key={period}
                  onPress={() => setDays(period)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: days === period, checked: days === period }}
                  className={`rounded-full px-3 py-1.5 ${
                    selected ? 'bg-brand-action' : 'border border-border-strong bg-card'
                  }`}
                >
                  <Text
                    className={`text-xs font-semibold ${selected ? 'text-on-brand' : 'text-text-body'}`}
                  >
                    {t('{period}d', { period })}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {query.isLoading && !query.data ? (
            <View className="mt-5">
              <View className="flex-row flex-wrap justify-between gap-y-3">
                <Skeleton className="h-20 w-[48%] rounded-xl" />
                <Skeleton className="h-20 w-[48%] rounded-xl" />
                <Skeleton className="h-20 w-[48%] rounded-xl" />
                <Skeleton className="h-20 w-[48%] rounded-xl" />
              </View>
              <Skeleton className="mt-6 h-48 rounded-xl" />
            </View>
          ) : query.isError ? (
            <View className="mt-8">
              <Text className="text-danger">
                {friendlyError(query.error, t('Failed to load training load'))}
              </Text>
              <Text className="mt-2 text-sm text-text-muted">
                {t(
                  'If this persists after a recent update, sign out and sign in again so the app can request performance access.',
                )}
              </Text>
              <Pressable
                accessibilityRole="button"
                className="mt-4 items-center rounded-xl border border-border-strong py-3.5 active:opacity-80"
                onPress={() => void query.refetch()}
              >
                <Text className="text-base font-semibold text-text-primary">{t('Retry')}</Text>
              </Pressable>
            </View>
          ) : summary ? (
            <>
              <View className="mt-5 flex-row flex-wrap justify-between gap-y-3">
                <SummaryCard
                  label={t('Fitness')}
                  value={roundLoad(summary.currentCTL)}
                  unit="CTL"
                />
                <SummaryCard
                  label={t('Fatigue')}
                  value={roundLoad(summary.currentATL)}
                  unit="ATL"
                />
                <SummaryCard label={t('Form')} value={roundLoad(summary.currentTSB)} unit="TSB" />
                {summary.avgTSS != null ? (
                  <SummaryCard label={t('Avg TSS')} value={roundLoad(summary.avgTSS)} unit="" />
                ) : null}
              </View>

              <Text
                className={`mt-4 text-sm font-semibold ${formStatusTextClass(summary.formColor)}`}
              >
                {summary.formStatus}
              </Text>
              {summary.formDescription ? (
                <Text className="mt-1 text-sm text-text-muted">{summary.formDescription}</Text>
              ) : null}

              {chart && chart.series.length > 0 ? (
                <View className="mt-6">
                  <LineSeriesChart
                    series={chart.series}
                    durationSec={chart.durationSec}
                    xUnit="days"
                    startXLabel={chart.startLabel}
                    endXLabel={chart.endLabel}
                    height={180}
                  />
                </View>
              ) : (
                <Text className="mt-6 text-sm text-text-muted">
                  {t('Not enough training history to chart yet.')}
                </Text>
              )}

              <Pressable
                accessibilityRole="link"
                className="mt-8 items-center rounded-xl border border-border-strong py-3.5 active:opacity-80"
                onPress={() => void openWeb()}
              >
                <Text className="text-base font-semibold text-text-primary">
                  {t('Open Performance')}
                </Text>
              </Pressable>
            </>
          ) : null}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

function SummaryCard({ label, value, unit }: { label: string; value: number; unit: string }) {
  return (
    <View accessible className="w-[48%] rounded-xl border border-border bg-card px-3 py-3">
      <Text className="text-[11px] font-bold uppercase tracking-wide text-text-muted">{label}</Text>
      <View className="mt-2 flex-row items-baseline gap-1">
        <Text className="text-xl font-semibold text-text-primary">{value}</Text>
        {unit ? <Text className="text-[11px] font-semibold text-text-muted">{unit}</Text> : null}
      </View>
    </View>
  );
}
