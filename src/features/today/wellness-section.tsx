/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md · designed-as-app */
import { router, type Href } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { SectionHeader } from '@/src/components/SectionHeader';

import { AppIcon, type IconName } from '@/src/components/AppIcon';
import { useRecentWellness } from '@/src/features/profile/useRecentWellness';
import { recoveryItemHref, recoveryItemTitle } from '@/src/features/recovery/mapRecovery';
import type { RecoveryContextItem } from '@/src/features/recovery/types';
import { WellnessOverviewSheet } from '@/src/features/wellness/WellnessOverviewSheet';
import { localDateYmd } from '@/src/lib/date';
import { APP_HREFS } from '@/src/linking/appHrefs';
import { useThemeColors } from '@/src/theme/useThemeColors';
import { localizeDecimal, t, tn } from '@/src/i18n';
import { useLargeText } from '@/src/hooks/useLargeText';

function staleCaption(
  hasCurrentDayWellness: boolean,
  latestWellnessDate: string | null,
): string | null {
  if (hasCurrentDayWellness || !latestWellnessDate) return null;
  const day = latestWellnessDate.slice(0, 10);
  const today = localDateYmd();
  if (day === today) return null;

  const latest = new Date(`${day}T12:00:00`);
  const now = new Date(`${today}T12:00:00`);
  const diffDays = Math.round((now.getTime() - latest.getTime()) / (24 * 60 * 60 * 1000));
  if (diffDays <= 0) return null;
  if (diffDays === 1) return t('Yesterday');
  return tn(diffDays, '{count} day ago', '{count} days ago');
}

function TrendBadge({
  value,
  lowerIsBetter = false,
}: {
  value: number | null;
  lowerIsBetter?: boolean;
}) {
  if (value == null || value === 0) return null;

  const isGood = lowerIsBetter ? value < 0 : value > 0;
  const sign = value > 0 ? '↑' : '↓';
  const percent = Math.abs(value);

  const bgClass = isGood
    ? 'bg-success/10 border border-success/25'
    : 'bg-danger/10 border border-danger/25';
  const textClass = isGood ? 'text-success' : 'text-danger';

  return (
    <View className={`rounded-full px-2 py-0.5 ${bgClass}`}>
      <Text className={`text-[11px] font-bold ${textClass}`}>
        {sign} {percent}%
      </Text>
    </View>
  );
}

function WellnessTile({
  label,
  value,
  unit,
  trend,
  lowerIsBetter = false,
  icon,
}: {
  label: string;
  value: string | number;
  unit: string;
  trend: number | null;
  lowerIsBetter?: boolean;
  icon: IconName;
}) {
  const { columnStyle } = useLargeText();
  const theme = useThemeColors();
  return (
    <View className="flex-1" style={columnStyle}>
      <View className="flex-row items-center gap-1.5">
        <AppIcon name={icon} size={13} tintColor={theme.textMuted} />
        <Text className="text-[11px] font-bold uppercase tracking-wide text-text-muted">
          {label}
        </Text>
      </View>
      <View className="mt-1 flex-row items-baseline gap-0.5">
        <Text className="text-xl font-semibold text-text-primary">{value}</Text>
        <Text className="text-[11px] font-semibold text-text-muted"> {unit}</Text>
      </View>
      <View className="mt-1.5 min-h-5 flex-row items-center">
        <TrendBadge value={trend} lowerIsBetter={lowerIsBetter} />
      </View>
    </View>
  );
}

function goToWellnessCheckIn() {
  router.push('/(app)/(tabs)/log?section=wellness' as Href);
}

function openRecoveryEvent(item?: RecoveryContextItem) {
  if (item) {
    router.push(recoveryItemHref(item));
    return;
  }
  router.push('/(app)/recovery-event' as Href);
}

type WellnessSectionProps = {
  recoveryItems: RecoveryContextItem[] | undefined;
  recoveryError?: boolean;
  recoveryErrorMessage?: string | null;
  onRetryRecovery?: () => void;
};

/** Merged wellness card: recent metrics, active recovery context, and check-in entry points. */
export function WellnessSection({
  recoveryItems,
  recoveryError,
  recoveryErrorMessage,
  onRetryRecovery,
}: WellnessSectionProps) {
  const { profile, sleepTrend, hrvTrend, rhrTrend, isLoading } = useRecentWellness();
  const [overviewOpen, setOverviewOpen] = useState(false);

  if (isLoading && !profile) {
    return (
      <View className="mt-6 flex-row gap-2.5">
        {[1, 2, 3].map((i) => (
          <View key={i} className="h-16 flex-1 animate-pulse rounded-lg bg-border/40" />
        ))}
      </View>
    );
  }

  const sleepVal =
    profile?.recentSleep != null ? localizeDecimal(profile.recentSleep.toFixed(1)) : null;
  const hrvVal = profile?.recentHRV ?? null;
  const rhrVal = profile?.restingHr ?? null;
  const hasAnyMetric = sleepVal != null || hrvVal != null || rhrVal != null;
  const caption = profile
    ? staleCaption(profile.hasCurrentDayWellness, profile.latestWellnessDate)
    : null;
  const sleepDate = profile?.recentSleepDate?.slice(0, 10);
  const sleepLabel =
    sleepDate && sleepDate !== profile?.latestWellnessDate?.slice(0, 10)
      ? [t('Sleep'), sleepDate].join(' · ')
      : t('Sleep');
  const overviewDate = profile?.latestWellnessDate
    ? profile.latestWellnessDate.slice(0, 10)
    : localDateYmd();
  const hasRecoveryItems = Boolean(recoveryItems?.length);

  return (
    <View className="mt-6">
      <View className="flex-row items-center justify-between">
        <SectionHeader title={t('Wellness')} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('Recovery events')}
          onPress={() => router.push(APP_HREFS.recoveryHistory as Href)}
          hitSlop={8}
        >
          <Text className="text-xs font-semibold text-brand">{t('History')}</Text>
        </Pressable>
      </View>

      {!hasAnyMetric ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('No recent wellness. Check in')}
          onPress={goToWellnessCheckIn}
          className="mt-3 active:opacity-90"
        >
          <Text className="text-sm text-text-body">{t('No recent wellness · Check in')}</Text>
        </Pressable>
      ) : (
        <>
          {caption ? <Text className="mt-1 text-[11px] text-text-muted">{caption}</Text> : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('Open wellness overview')}
            accessibilityValue={{
              text: [
                sleepVal != null ? `${sleepLabel} ${sleepVal} ${t('hrs')}` : null,
                hrvVal != null ? `HRV ${hrvVal} ms` : null,
                rhrVal != null ? `${t('Resting HR')} ${rhrVal} ${t('bpm')}` : null,
              ]
                .filter(Boolean)
                .join(', '),
            }}
            onPress={() => setOverviewOpen(true)}
            className="mt-3 flex-row flex-wrap gap-2.5 active:opacity-90"
          >
            {sleepVal != null ? (
              <WellnessTile
                label={sleepLabel}
                value={sleepVal}
                unit={t('hrs')}
                trend={sleepTrend}
                icon="moon-stars"
              />
            ) : null}
            {hrvVal != null ? (
              <WellnessTile
                label="HRV"
                value={hrvVal}
                unit="ms"
                trend={hrvTrend}
                icon="heartbeat"
              />
            ) : null}
            {rhrVal != null ? (
              <WellnessTile
                label={t('Resting HR')}
                value={rhrVal}
                unit={t('bpm')}
                trend={rhrTrend}
                icon="heart"
                lowerIsBetter
              />
            ) : null}
          </Pressable>
        </>
      )}

      {recoveryError ? (
        <View className="mt-3 rounded-xl border border-danger/40 bg-tint-error p-3">
          <Text className="text-sm text-danger">
            {recoveryErrorMessage || t('Couldn’t load recovery events')}
          </Text>
          {onRetryRecovery ? (
            <Pressable
              accessibilityRole="button"
              className="mt-2"
              hitSlop={8}
              onPress={onRetryRecovery}
            >
              <Text className="font-semibold text-brand">{t('Retry')}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {!recoveryError ? (
        <View className="mt-3">
          {hasRecoveryItems ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('View recovery context')}
              accessibilityValue={{ text: recoveryItems!.map(recoveryItemTitle).join(', ') }}
              className="active:opacity-80"
              hitSlop={8}
              onPress={() => openRecoveryEvent(recoveryItems![0])}
            >
              <Text className="text-sm text-text-body">
                {recoveryItemTitle(recoveryItems![0]!)}
                {recoveryItems!.length > 1
                  ? ` · ${tn(recoveryItems!.length - 1, '+{count} more', '+{count} more')}`
                  : ''}
              </Text>
            </Pressable>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('Log recovery event')}
            className="mt-1 self-start active:opacity-80"
            hitSlop={8}
            onPress={() => openRecoveryEvent()}
          >
            <Text className="text-sm font-semibold text-brand">{t('Log recovery event')}</Text>
          </Pressable>
        </View>
      ) : null}

      <WellnessOverviewSheet
        visible={overviewOpen}
        date={overviewDate}
        onClose={() => setOverviewOpen(false)}
      />
    </View>
  );
}
