/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md · designed-as-app */
import { Text, View } from 'react-native';

import { Spinner } from '@/src/components/Spinner';

import { useThemeColors } from '@/src/theme/useThemeColors';
import { BarSeriesChart, powerCurveToItems, zoneBarsToItems } from './charts/BarSeriesChart';
import { LineSeriesChart } from './charts/LineSeriesChart';
import { useActivityPowerCurveQuery, useActivityStreamsQuery } from './useActivity';
import { t } from '@/src/i18n';

type Props = {
  workoutId: string;
};

/** Title from series actually present (not a hard-coded "Power & heart rate"). */
export function streamSeriesTitle(labels: string[]): string {
  const cleaned = labels.map((l) => l.replace(/\s*\(.*?\)\s*/g, '').trim()).filter(Boolean);
  if (cleaned.length === 0) return t('Streams');
  if (cleaned.length === 1) return cleaned[0]!;
  if (cleaned.length === 2) return `${cleaned[0]} & ${cleaned[1]}`;
  return cleaned.join(' · ');
}

export function ActivityCharts({ workoutId }: Props) {
  const theme = useThemeColors();
  const streams = useActivityStreamsQuery(workoutId);
  const curve = useActivityPowerCurveQuery(workoutId);

  const loading = (streams.isLoading || curve.isLoading) && !streams.data && !curve.data;
  const streamData = streams.data;
  const curveData = curve.data;
  const hasAny =
    Boolean(streamData?.series.length) ||
    Boolean(streamData?.zones?.bars.length) ||
    Boolean(curveData?.points.length);

  if (loading) {
    return (
      <View className="mt-6 items-center py-4">
        <Spinner />
        <Text className="mt-2 text-sm text-text-muted">{t('Loading charts…')}</Text>
      </View>
    );
  }

  if (streams.isError && curve.isError) {
    return (
      <View className="mt-6">
        <Text
          accessibilityRole="header"
          className="text-xs uppercase tracking-wide text-text-muted"
        >
          {t('Charts')}
        </Text>
        <Text className="mt-2 text-sm text-text-muted">
          {t('Charts unavailable for this workout.')}
        </Text>
      </View>
    );
  }

  if (!hasAny) {
    return null;
  }

  return (
    <View className="mt-6">
      <Text accessibilityRole="header" className="text-xs uppercase tracking-wide text-text-muted">
        {t('Charts')}
      </Text>

      {streamData && streamData.series.length > 0 ? (
        <View className="mt-4">
          <Text className="mb-2 text-sm font-medium text-text-body">
            {streamSeriesTitle(streamData.series.map((s) => s.label))}
          </Text>
          <LineSeriesChart series={streamData.series} durationSec={streamData.durationSec} />
        </View>
      ) : null}

      {streamData?.zones && streamData.zones.bars.length > 0 ? (
        <View className="mt-6">
          <Text className="mb-1 text-sm font-medium text-text-body">
            {streamData.zones.channelLabel}
          </Text>
          <BarSeriesChart items={zoneBarsToItems(streamData.zones.bars, theme)} />
        </View>
      ) : null}

      {curveData && curveData.points.length > 0 ? (
        <View className="mt-6">
          <Text className="mb-1 text-sm font-medium text-text-body">{t('Power curve')}</Text>
          {curveData.peak20min != null ? (
            <Text className="mb-2 text-xs text-text-muted">
              {t('Peak 20 min · {peak20min} W', { peak20min: curveData.peak20min })}
            </Text>
          ) : null}
          <BarSeriesChart items={powerCurveToItems(curveData.points)} />
        </View>
      ) : null}
    </View>
  );
}
