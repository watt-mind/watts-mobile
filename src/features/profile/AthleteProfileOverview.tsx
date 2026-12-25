/* Hallmark · genre: modern-minimal · macrostructure: Workbench · design-system: docs/DESIGN.md · designed-as-app */
import { useAnnounce } from '@/src/hooks/useAnnounce';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { Spinner } from '@/src/components/Spinner';
import { friendlyError } from '@/src/api/errors';
import { QuotaLimitCard } from '@/src/features/subscriptions/QuotaLimitCard';
import { parseQuotaError, type QuotaInfo } from '@/src/features/subscriptions/quota';
import { AnimatedPressable } from '@/src/components/AnimatedPressable';
import { ScoreChip } from '@/src/components/ScoreChip';
import { Skeleton } from '@/src/components/Skeleton';
import { hapticError, hapticLight, hapticSuccess } from '@/src/lib/haptics';

import { ActivityGlanceStrip } from './ActivityGlanceStrip';
import { AthleteReportSheet } from './AthleteReportSheet';
import { AthleteStatusBadge } from './AthleteStatusBadge';
import {
  fetchLatestAthleteProfileReport,
  generateAthleteProfile,
  pollAthleteProfileReport,
} from './athleteReport';
import { ageFromDob, countryFlag } from './mapProfile';
import type { AthleteProfile } from './types';
import { t } from '@/src/i18n';

export const ATHLETE_PROFILE_REPORT_KEY = ['reports', 'athlete-profile', 'latest'] as const;

export function AthleteProfileOverview({
  profile,
  onOpenWebReport,
  onReauth,
}: {
  profile: AthleteProfile;
  onOpenWebReport: () => void;
  onReauth: () => void;
}) {
  const queryClient = useQueryClient();
  const reportQuery = useQuery({
    queryKey: ATHLETE_PROFILE_REPORT_KEY,
    queryFn: fetchLatestAthleteProfileReport,
    staleTime: 30_000,
    refetchInterval: ({ state }) =>
      state.data?.status === 'PENDING' || state.data?.status === 'PROCESSING' ? 10_000 : false,
    retry: (count, error) => {
      const status = (error as { status?: number } | null)?.status;
      if (status === 401 || status === 403) return false;
      return count < 2;
    },
  });

  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  useAnnounce(syncError);
  const [syncQuota, setSyncQuota] = useState<QuotaInfo | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);

  const flag = countryFlag(profile.country);
  const age = ageFromDob(profile.dob);
  const displayName = profile.name || profile.nickname || profile.email || t('Athlete');
  const reportForbidden =
    reportQuery.isError &&
    ((reportQuery.error as { status?: number } | null)?.status === 401 ||
      (reportQuery.error as { status?: number } | null)?.status === 403);

  const completedReport = reportQuery.data?.status === 'COMPLETED' ? reportQuery.data : null;
  const canOpenLiteSheet = Boolean(
    completedReport?.executiveSummary || (completedReport?.sections.length ?? 0) > 0,
  );

  const onSync = async () => {
    setSyncError(null);
    setSyncQuota(null);
    setSyncing(true);
    hapticLight();
    try {
      await generateAthleteProfile();
      const report = await pollAthleteProfileReport();
      queryClient.setQueryData(ATHLETE_PROFILE_REPORT_KEY, report);
      if (report?.status === 'FAILED') {
        hapticError();
        setSyncError(t('Profile generation failed. Try again or open Coach Watts.'));
      } else if (report?.status === 'COMPLETED') {
        hapticSuccess();
      }
    } catch (err) {
      hapticError();
      const quota = parseQuotaError(err, 'ATHLETE_REPORT');
      if (quota) {
        setSyncQuota(quota);
        return;
      }
      const status = (err as { status?: number } | null)?.status;
      if (status === 401 || status === 403) {
        setSyncError(
          t(
            'This session cannot generate AI reports. Sign out and sign in again to refresh permissions.',
          ),
        );
      } else {
        setSyncError(friendlyError(err, t('Could not sync athlete profile')));
      }
    } finally {
      setSyncing(false);
    }
  };

  return (
    <View className="mb-6">
      <View className="flex-row items-start justify-between gap-3">
        <View className="min-w-0 flex-1">
          <View className="flex-row items-center gap-2">
            {flag ? <Text className="text-2xl">{flag}</Text> : null}
            <Text
              accessibilityRole="header"
              className="shrink text-2xl font-semibold text-text-primary"
              numberOfLines={2}
            >
              {displayName}
            </Text>
          </View>
          {age != null ? (
            <Text className="mt-1 text-sm text-text-muted">{t('{age} yrs', { age })}</Text>
          ) : null}
        </View>
        {!reportForbidden ? (
          <AnimatedPressable
            accessibilityRole="button"
            accessibilityLabel={t('Sync athlete profile')}
            disabled={syncing}
            hitSlop={8}
            onPress={() => void onSync()}
            className="min-h-11 min-w-11 items-center justify-center rounded-full border border-border-strong px-3"
          >
            {syncing ? (
              <Spinner size="small" />
            ) : (
              <Text className="text-xs font-semibold text-brand">{t('Sync')}</Text>
            )}
          </AnimatedPressable>
        ) : null}
      </View>

      <HrMetrics maxHr={profile.maxHr} restingHr={profile.restingHr} lthr={profile.lthr} />

      <ActivityGlanceStrip />

      <View className="mt-5">
        {reportQuery.isLoading && !reportQuery.data ? (
          <View>
            <Skeleton className="h-3 w-28" />
            <Skeleton className="mt-3 h-4 w-full" />
            <Skeleton className="mt-2 h-4 w-5/6" />
            <Skeleton className="mt-2 h-4 w-2/3" />
          </View>
        ) : reportForbidden ? (
          <View className="rounded-xl border border-border-strong bg-card px-4 py-3.5">
            <Text className="text-sm text-text-muted">
              {t(
                'New permissions are available for AI reports — a quick access update unlocks them.',
              )}
            </Text>
            <AnimatedPressable
              accessibilityRole="button"
              className="mt-3 self-start"
              hitSlop={8}
              onPress={() => {
                hapticLight();
                onReauth();
              }}
            >
              <Text className="text-sm font-semibold text-brand">{t('Update access')}</Text>
            </AnimatedPressable>
            <AnimatedPressable
              accessibilityRole="link"
              className="mt-3 self-start"
              hitSlop={8}
              onPress={() => {
                hapticLight();
                onOpenWebReport();
              }}
            >
              <Text className="text-sm font-semibold text-text-body">
                {t('Open Athlete Profile')}
              </Text>
            </AnimatedPressable>
          </View>
        ) : reportQuery.isError ? (
          <View className="rounded-xl border border-danger/40 bg-tint-error px-4 py-3.5">
            <Text className="text-sm text-danger">
              {friendlyError(reportQuery.error, t('Could not load AI profile'))}
            </Text>
            <AnimatedPressable
              accessibilityRole="button"
              className="mt-3 self-start"
              hitSlop={8}
              onPress={() => {
                hapticLight();
                void reportQuery.refetch();
              }}
            >
              <Text className="text-sm font-semibold text-brand">{t('Retry')}</Text>
            </AnimatedPressable>
          </View>
        ) : reportQuery.data?.status === 'PENDING' || reportQuery.data?.status === 'PROCESSING' ? (
          <Text className="text-sm text-text-muted">{t('Generating your athlete profile…')}</Text>
        ) : completedReport?.executiveSummary ? (
          <AnimatedPressable
            accessibilityRole="button"
            accessibilityLabel={t('View AI athlete profile report')}
            accessibilityValue={{
              text: [
                completedReport.executiveSummary,
                ...completedReport.scores.map((chip) => `${chip.label} ${chip.score}/10`),
                completedReport.recommendationsSummary,
              ]
                .filter(Boolean)
                .join(', '),
            }}
            disabled={!canOpenLiteSheet}
            onPress={() => {
              hapticLight();
              setSheetOpen(true);
            }}
          >
            {completedReport.fitnessStatusBadge ? (
              <View className="mb-2 self-start">
                <AthleteStatusBadge badge={completedReport.fitnessStatusBadge} />
              </View>
            ) : (
              <Text className="mb-2 text-xs font-semibold text-text-muted">{t('Latest sync')}</Text>
            )}
            <Text className="text-sm leading-5 text-text-body">
              {completedReport.executiveSummary}
            </Text>
            {completedReport.scores.length > 0 ? (
              <View
                importantForAccessibility="no-hide-descendants"
                className="mt-3 flex-row flex-wrap gap-2"
              >
                {completedReport.scores.map((chip) => (
                  <ScoreChip key={chip.key} label={chip.label} score={chip.score} />
                ))}
              </View>
            ) : null}
            {completedReport.recommendationsSummary ? (
              <Text className="mt-3 text-sm text-text-muted">
                {completedReport.recommendationsSummary}
              </Text>
            ) : null}
            {canOpenLiteSheet ? (
              <Text className="mt-3 text-sm font-semibold text-brand">{t('View report')}</Text>
            ) : null}
          </AnimatedPressable>
        ) : (
          <Text className="text-sm text-text-muted">
            {t('No AI athlete profile yet. Sync to generate one, or open the full report.')}
          </Text>
        )}

        {syncQuota ? (
          <QuotaLimitCard
            className="mt-3"
            compact
            info={syncQuota}
            surface="athlete_report"
            onDismiss={() => setSyncQuota(null)}
          />
        ) : null}

        {syncError ? (
          <View className="mt-3 rounded-xl border border-danger/40 bg-tint-error px-4 py-3.5">
            <Text accessibilityLiveRegion="polite" className="text-sm text-danger">
              {syncError}
            </Text>
          </View>
        ) : null}

        <AnimatedPressable
          accessibilityRole="link"
          className="mt-4 self-start"
          hitSlop={8}
          onPress={() => {
            hapticLight();
            onOpenWebReport();
          }}
        >
          <Text className="text-sm font-semibold text-brand">{t('Open full report')}</Text>
        </AnimatedPressable>
      </View>

      <AthleteReportSheet
        visible={sheetOpen}
        report={completedReport}
        onClose={() => setSheetOpen(false)}
        onOpenWeb={() => {
          setSheetOpen(false);
          onOpenWebReport();
        }}
      />
    </View>
  );
}

/** Lead Max HR + secondary resting/LTHR — breaks the equal three-tile grid. */
function HrMetrics({
  maxHr,
  restingHr,
  lthr,
}: {
  maxHr: number | null;
  restingHr: number | null;
  lthr: number | null;
}) {
  return (
    <View className="mt-5 flex-row items-end gap-5 border-b border-border/80 pb-4">
      <View accessible className="min-w-0 flex-[1.35]">
        <Text className="text-xs uppercase tracking-wide text-text-muted">{t('Max HR')}</Text>
        <View className="mt-1 flex-row items-baseline gap-1.5">
          <Text className="text-3xl font-semibold text-text-primary">
            {maxHr != null ? Math.round(maxHr) : '—'}
          </Text>
          {maxHr != null ? <Text className="text-sm text-text-muted">{t('bpm')}</Text> : null}
        </View>
      </View>
      <View className="min-w-0 flex-1 gap-2.5">
        <HrSecondary label={t('Resting')} value={restingHr} />
        <HrSecondary label="LTHR" value={lthr} />
      </View>
    </View>
  );
}

function HrSecondary({ label, value }: { label: string; value: number | null }) {
  return (
    <View accessible className="flex-row items-baseline justify-between gap-2">
      <Text className="text-xs text-text-muted">{label}</Text>
      <Text className="text-base font-semibold text-text-primary">
        {value != null ? t('{value} bpm', { value: Math.round(value) }) : '—'}
      </Text>
    </View>
  );
}
