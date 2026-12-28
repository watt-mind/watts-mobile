/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md · designed-as-app */
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { SectionHeader } from '@/src/components/SectionHeader';

import { useAuth } from '@/src/auth/AuthContext';
import { openInstanceWeb } from '@/src/features/account/openInstanceWeb';
import { UpdateAccessCard } from '@/src/features/account/UpdateAccessCard';

import {
  formatTsb,
  formStatusTextClass,
  mapPmcTrends,
  performanceWebPath,
  roundLoad,
} from './mapPmc';
import { TrainingLoadSheet } from './TrainingLoadSheet';
import { usePmcQuery } from './usePmc';
import { t } from '@/src/i18n';
import { useLargeText } from '@/src/hooks/useLargeText';

function TrendBadge({
  value,
  unit,
  lowerIsBetter = false,
}: {
  value: number | null;
  unit: string;
  lowerIsBetter?: boolean;
}) {
  if (value == null || value === 0) return null;

  const isGood = lowerIsBetter ? value < 0 : value > 0;
  const sign = value > 0 ? '↑' : '↓';
  const bgClass = isGood
    ? 'bg-success/10 border border-success/25'
    : 'bg-danger/10 border border-danger/25';
  const textClass = isGood ? 'text-success' : 'text-danger';

  return (
    <View className={`rounded-full px-1.5 py-0.5 ${bgClass}`}>
      <Text className={`text-[11px] font-bold ${textClass}`}>
        {sign} {Math.abs(value)}
        {unit}
      </Text>
    </View>
  );
}

export function TrainingLoadGlance() {
  const { instanceUrl } = useAuth();
  const query = usePmcQuery(90);
  const [open, setOpen] = useState(false);

  if (query.isLoading && !query.data) {
    return (
      // key forces a remount when swapping to content — see MonthlyProgressGlance.
      <View
        key="skeleton"
        className="mt-6 h-24 animate-pulse rounded-xl border border-border bg-card"
      />
    );
  }

  const status = (query.error as { status?: number } | null)?.status;
  const forbidden = query.isError && (status === 401 || status === 403);

  if (forbidden) {
    return (
      <UpdateAccessCard
        key="forbidden"
        sectionLabel={t('Training Load & Form')}
        onOpenWeb={() => void openInstanceWeb(instanceUrl, performanceWebPath())}
      />
    );
  }

  if (query.isError || !query.data) {
    return null;
  }

  const { summary } = query.data;
  const trends = mapPmcTrends(query.data);
  const statusClass = formStatusTextClass(summary.formColor);

  return (
    <View key="content" className="mt-6">
      <SectionHeader title={t('Training Load & Form')} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('Open training load and form')}
        accessibilityValue={{
          text: [
            `${t('Fitness')} ${roundLoad(summary.currentCTL)}`,
            `${t('Fatigue')} ${roundLoad(summary.currentATL)}`,
            `${t('Form')} ${formatTsb(summary.currentTSB)}`,
            summary.formStatus,
          ].join(', '),
        }}
        onPress={() => setOpen(true)}
        className="mt-3 active:opacity-90"
      >
        <View className="flex-row flex-wrap items-end justify-between gap-3">
          <LoadCell
            label={t('Fitness')}
            sublabel="CTL"
            value={String(roundLoad(summary.currentCTL))}
            trend={trends.ctl}
            trendUnit={trends.ctlUnit}
          />
          <LoadCell
            label={t('Fatigue')}
            sublabel="ATL"
            value={String(roundLoad(summary.currentATL))}
            trend={trends.atl}
            trendUnit={trends.atlUnit}
            lowerIsBetter
          />
          <LoadCell
            label={t('Form')}
            sublabel="TSB"
            value={formatTsb(summary.currentTSB)}
            trend={trends.tsb}
            trendUnit=""
          />
        </View>
        <Text className={`mt-3 text-xs font-semibold ${statusClass}`}>
          {summary.formStatus}
          {summary.formDescription ? ` · ${summary.formDescription}` : ''}
        </Text>
      </Pressable>

      <TrainingLoadSheet visible={open} onClose={() => setOpen(false)} />
    </View>
  );
}

function LoadCell({
  label,
  sublabel,
  value,
  trend,
  trendUnit = '%',
  lowerIsBetter = false,
}: {
  label: string;
  sublabel: string;
  value: string;
  trend: number | null;
  trendUnit?: string;
  lowerIsBetter?: boolean;
}) {
  const { columnStyle } = useLargeText();
  return (
    <View className="flex-1" style={columnStyle}>
      <Text className="text-[11px] font-bold uppercase tracking-wide text-text-muted">{label}</Text>
      <Text className="text-[11px] font-normal lowercase text-text-muted">({sublabel})</Text>
      <View className="mt-1 flex-row flex-wrap items-center gap-1.5">
        <Text className="text-xl font-semibold text-text-primary">{value}</Text>
        <TrendBadge value={trend} unit={trendUnit} lowerIsBetter={lowerIsBetter} />
      </View>
    </View>
  );
}
