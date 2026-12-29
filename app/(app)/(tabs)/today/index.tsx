import { friendlyError, httpStatus } from '@/src/api/errors';
/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md · designed-as-app */
import { useQueryClient } from '@tanstack/react-query';
import { type Href, router } from 'expo-router';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Alert, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-screens/experimental';

import { useAuth } from '@/src/auth/AuthContext';
import { AnimatedPressable } from '@/src/components/AnimatedPressable';
import { AppIcon } from '@/src/components/AppIcon';
import { Button } from '@/src/components/Button';
import { OfflineBanner } from '@/src/components/OfflineBanner';
import { Skeleton, SkeletonScreen } from '@/src/components/Skeleton';
import { SportIcon } from '@/src/components/SportIcon';
import { openInstanceWeb } from '@/src/features/account/openInstanceWeb';
import { FinishSetupCard } from '@/src/features/activation/FinishSetupCard';
import { useActivationStatus } from '@/src/features/activation/useActivationStatus';
import {
  ACTIVITY_GLANCE_PLANNED_KEY,
  ACTIVITY_GLANCE_WORKOUTS_KEY,
  invalidatePlannedWorkoutCaches,
  PLAN_PROPOSAL_QUERY_KEY,
} from '@/src/features/activity/plannedCaches';
import {
  useCompletePlannedWorkout,
  useRecentActivityQuery,
  useSkipPlannedWorkout,
  useUpcomingPlannedQuery,
} from '@/src/features/activity/useActivity';
import { useHealthSyncPreferences } from '@/src/features/health/useHealthSyncPreferences';
import { useIntegrationStatus } from '@/src/features/integrations/useIntegrationStatus';
import { isDailyCheckinCompleted } from '@/src/features/log/isDailyCheckinCompleted';
import { useDailyCheckinQuery } from '@/src/features/log/useDailyCheckin';
import { FuelStateDecisionLink } from '@/src/features/nutrition/FuelStateDecisionLink';
import { NutritionGlance } from '@/src/features/nutrition/NutritionGlance';
import { useTodayNutritionQuery } from '@/src/features/nutrition/useNutrition';
import { TrainingLoadGlance } from '@/src/features/performance/TrainingLoadGlance';
import { pmcQueryKey } from '@/src/features/performance/usePmc';
import { PlanProposalCard } from '@/src/features/plans/PlanProposalCard';
import { useGenerateStructureMutation } from '@/src/features/plans/usePlans';
import { isNutritionTrackingEnabled } from '@/src/features/profile/mapProfile';
import { currentProfileDay } from '@/src/features/profile/profileDay';
import { useAthleteProfileQuery } from '@/src/features/profile/useProfile';
import { DASHBOARD_PROFILE_KEY } from '@/src/features/profile/useRecentWellness';
import { useActiveRecoveryQuery } from '@/src/features/recovery/useRecovery';
import { MonthlyProgressGlance } from '@/src/features/stats/MonthlyProgressGlance';
import { monthlyComparisonQueryKey } from '@/src/features/stats/useMonthlyProgress';
import { AllowanceHint } from '@/src/features/subscriptions/AllowanceHint';
import {
  parseQuotaError,
  quotaHeadline,
  type QuotaInfo,
  quotaResetLine,
} from '@/src/features/subscriptions/quota';
import { QuotaLimitCard } from '@/src/features/subscriptions/QuotaLimitCard';
import { useRefreshQuotaAllowances } from '@/src/features/subscriptions/useQuotaAllowances';
import { type AdHocWorkoutRequest, fetchAdHocGenerateStatus } from '@/src/features/today/adHocApi';
import { AnalysisReadyCard } from '@/src/features/today/analysis-ready-card';
import { AnalyzeReadinessPanel } from '@/src/features/today/AnalyzeReadinessPanel';
import { fetchRecommendationStatus, fetchTodayView } from '@/src/features/today/api';
import { ComingUpStrip } from '@/src/features/today/coming-up-strip';
import { CreateAdHocWorkoutSheet } from '@/src/features/today/CreateAdHocWorkoutSheet';
import { greetingComma, greetingName } from '@/src/features/today/greeting';
import {
  confidenceFilledCount,
  formatDuration,
  type HeroTone,
  heroToneForAction,
  mapRecommendationDetail,
  unfinishedAnalysis,
} from '@/src/features/today/mapTodayPayload';
import { type MoreAction, MoreActionsSheet } from '@/src/features/today/more-actions-sheet';
import { RecentlyTeaser } from '@/src/features/today/recently-teaser';
import { RecommendationDetailSheet } from '@/src/features/today/RecommendationDetailSheet';
import { RefineRecommendationSheet } from '@/src/features/today/RefineRecommendationSheet';
import { syncTodayWidget } from '@/src/features/today/syncTodayWidget';
import type { ActivityRecommendationApi, TodayPlannedWorkout } from '@/src/features/today/types';
import { UpcomingEventsGlance } from '@/src/features/today/UpcomingEventsGlance';
import {
  todayQueryKey,
  useAcceptRecommendation,
  useGenerateAdHocWorkout,
  useGenerateTodayRecommendation,
  useTodayQuery,
} from '@/src/features/today/useToday';
import { WeekGlanceStrip } from '@/src/features/today/week-glance-strip';
import { WellnessSection } from '@/src/features/today/wellness-section';
import { useAnnounce } from '@/src/hooks/useAnnounce';
import { useLocalToday } from '@/src/hooks/useLocalToday';
import { useOfflineCached } from '@/src/hooks/useOfflineCached';
import { useTabScrollPadding } from '@/src/hooks/useTabScrollPadding';
import { dateLocale, t } from '@/src/i18n';
import { localDateFromYmd, localDateKey } from '@/src/lib/date';
import { hapticError, hapticLight, hapticSuccess } from '@/src/lib/haptics';
import { humanizeWorkoutType } from '@/src/lib/humanizeWorkoutType';
import { APP_HREFS } from '@/src/linking/appHrefs';
import { useThemeColors } from '@/src/theme/useThemeColors';

type RequestState = 'idle' | 'generating' | 'error' | 'quota';

/** A failed request, for the sheet that started it: what the screen shows is behind the sheet. */
function sheetError(
  state: RequestState,
  message: string | null,
  quota: QuotaInfo | null,
): string | null {
  if (state === 'error') return message;
  if (state !== 'quota' || !quota) return null;
  return [quotaHeadline(quota), quotaResetLine(quota)].filter(Boolean).join('\n');
}

function openPlannedWorkout(id: string) {
  router.push(APP_HREFS.plannedDetail(id) as Href);
}

function openDiscussWithCoach() {
  router.push('/(app)/(tabs)/coach?discuss=1' as Href);
}

const HERO_TONE_CLASSES: Record<HeroTone, { accent: string; kicker: string; fill: string }> = {
  train: {
    accent: 'border-l-brand',
    kicker: 'text-brand',
    fill: 'bg-brand',
  },
  rest: {
    accent: 'border-l-recovery',
    kicker: 'text-recovery',
    fill: 'bg-recovery',
  },
  modify: {
    accent: 'border-l-modify',
    kicker: 'text-modify',
    fill: 'bg-modify',
  },
};

function ConfidenceDots({ confidence, fillClass }: { confidence: number; fillClass: string }) {
  const filled = confidenceFilledCount(confidence);
  if (filled == null) return null;
  return (
    <View
      accessible
      accessibilityLabel={t('Confidence {filled} of 3', { filled })}
      className="ml-2 flex-row items-center gap-1"
    >
      {[1, 2, 3].map((n) => (
        <View
          key={n}
          className={`h-1.5 w-1.5 rounded-full ${n <= filled ? fillClass : 'bg-border-strong'}`}
        />
      ))}
    </View>
  );
}

function greetingPhraseForNow(): string {
  const hour = new Date().getHours();
  if (hour < 12) return t('Good morning');
  if (hour < 18) return t('Good afternoon');
  return t('Good evening');
}

function PlannedSummaryCard({
  planned,
  hero = false,
}: {
  planned: TodayPlannedWorkout;
  hero?: boolean;
}) {
  return (
    <AnimatedPressable
      accessibilityRole="button"
      className={`${hero ? 'mt-6 rounded-2xl' : 'mt-4 rounded-xl'} border border-border bg-card p-4`}
      onPress={() => openPlannedWorkout(planned.id)}
    >
      <View className="flex-row items-start gap-3">
        <SportIcon type={planned.type} size={hero ? 40 : 32} />
        <View className="min-w-0 flex-1">
          <Text className="text-xs uppercase tracking-wide text-text-muted">
            {hero ? t('Today’s planned workout') : t('Planned workout')}
          </Text>
          <Text
            className={`${hero ? 'mt-2 text-2xl' : 'mt-1 text-lg'} font-semibold text-text-primary`}
          >
            {planned.title}
          </Text>
          <Text className="mt-2 text-sm text-text-muted">
            {[
              humanizeWorkoutType(planned.type),
              formatDuration(planned.durationSec),
              planned.tss != null ? t('TSS {tss}', { tss: Math.round(planned.tss) }) : null,
              planned.structureSummary,
              planned.settledLabel,
            ]
              .filter(Boolean)
              .join(' · ')}
          </Text>
          {hero && planned.description ? (
            <Text className="mt-3 text-base leading-6 text-text-body" numberOfLines={3}>
              {planned.description}
            </Text>
          ) : null}
        </View>
      </View>
    </AnimatedPressable>
  );
}

/** Staggered fade-in-up used for the Today sections; `order` sets the delay slot. */
function EnterSection({ order, children }: { order: number; children: ReactNode }) {
  return (
    <Animated.View entering={FadeInDown.duration(300).delay(order * 60)}>{children}</Animated.View>
  );
}

export default function TodayScreen() {
  const theme = useThemeColors();

  const { instanceUrl, user } = useAuth();
  const athleteName = greetingName(user?.name, user?.email);
  const greetingPhrase = greetingPhraseForNow();
  const queryClient = useQueryClient();
  const tabBottomPad = useTabScrollPadding();
  const { data, isLoading, isError, error, refetch, dataUpdatedAt } = useTodayQuery();
  const {
    data: activeRecovery,
    isError: recoveryError,
    error: recoveryErr,
    refetch: refetchRecovery,
  } = useActiveRecoveryQuery();
  const upcomingQuery = useUpcomingPlannedQuery();
  const recentQuery = useRecentActivityQuery();
  const profileQuery = useAthleteProfileQuery();
  const athleteDay = useLocalToday(profileQuery.data?.timezone);
  const dailyCheckinQuery = useDailyCheckinQuery();
  const nutritionEnabled = isNutritionTrackingEnabled(profileQuery.data);
  const nutritionQuery = useTodayNutritionQuery(athleteDay, { enabled: nutritionEnabled });
  const { isSuccess: integrationsReady, connectedCount } = useIntegrationStatus();
  const { preferences: healthSyncPrefs } = useHealthSyncPreferences();
  const { data: activation } = useActivationStatus();
  const showFinishSetup = Boolean(
    activation?.supportsActivation && activation.softActivated && !activation.fullyActivated,
  );
  // Phone-only Health Sync counts as connected data — don't nudge OAuth apps.
  const showConnectDeviceCue =
    !showFinishSetup &&
    integrationsReady &&
    connectedCount === 0 &&
    !healthSyncPrefs.syncEnabled &&
    !activation?.hasUsableData;
  const structureMutation = useGenerateStructureMutation();
  const plannedId = data?.plannedWorkout?.id;
  const completePlannedMutation = useCompletePlannedWorkout(plannedId, data?.plannedWorkout?.date);
  const skipPlannedMutation = useSkipPlannedWorkout(plannedId, data?.plannedWorkout?.date);

  const checkinCompleted = isDailyCheckinCompleted(dailyCheckinQuery.data);

  const [actionError, setActionError] = useState<string | null>(null);
  useAnnounce(actionError);

  /** The change went through, but the session has no steps now. */
  const offerStructure = (plannedWorkoutId: string) => {
    Alert.alert(
      t('Session has no steps yet'),
      t(
        'The session was changed, but its new steps couldn’t be created. Do you want to try again?',
      ),
      [
        { text: t('Not now'), style: 'cancel' },
        {
          text: t('Generate structure'),
          onPress: () =>
            structureMutation.mutate(
              { plannedWorkoutId },
              {
                onSuccess: () => hapticSuccess(),
                onError: (err) => {
                  hapticError();
                  setActionError(friendlyError(err, t('The generation didn’t finish. Try again.')));
                },
              },
            ),
        },
      ],
    );
  };

  const acceptMutation = useAcceptRecommendation(offerStructure);
  const [genState, setGenState] = useState<RequestState>('idle');
  const [genError, setGenError] = useState<string | null>(null);
  const [genQuota, setGenQuota] = useState<QuotaInfo | null>(null);
  const refreshAllowances = useRefreshQuotaAllowances();
  const [detailOpen, setDetailOpen] = useState(false);
  const [refineOpen, setRefineOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [adhocOpen, setAdhocOpen] = useState(false);
  const [adhocState, setAdhocState] = useState<RequestState>('idle');
  const [adhocError, setAdhocError] = useState<string | null>(null);
  /** The request went through, but how it ended is unknown. */
  const [adhocUnconfirmed, setAdhocUnconfirmed] = useState(false);
  const [adhocQuota, setAdhocQuota] = useState<QuotaInfo | null>(null);
  // A new key empties the sheet. It changes once the generation is done, so that the text
  // survives until then.
  const [refineDraft, setRefineDraft] = useState(0);
  const [adhocDraft, setAdhocDraft] = useState(0);
  /** The text of the last analysis until one succeeds, to send again on the same day. */
  const lastFeedbackRef = useRef<{ day: string; text?: string } | null>(null);
  const generateMutation = useGenerateTodayRecommendation();
  const adhocMutation = useGenerateAdHocWorkout();
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // Epoch/token for the generate-status poll. Bumped each time a new generation
  // starts so a slow/late tick from a prior generation can recognize it's stale
  // and no-op instead of clobbering a newer generation's interval or genState.
  const genTokenRef = useRef(0);
  // Token the currently-scheduled interval belongs to, so clearGeneratePoll can
  // avoid tearing down a newer generation's interval when called from a stale tick.
  const pollTokenRef = useRef(0);
  const adhocPollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const statusFailRef = useRef(0);
  const adhocFailRef = useRef(0);
  const generatingBusy = genState === 'generating' || generateMutation.isPending;
  const adhocBusy = adhocState === 'generating' || adhocMutation.isPending;
  const actionsBusy = generatingBusy || adhocBusy;

  /**
   * Clears the generate-status poll interval. When `token` is provided, only
   * clears if it still matches the interval actually scheduled (`pollTokenRef`) —
   * this prevents a stale tick from a superseded generation from clearing a
   * newer generation's interval. Omit `token` to force-clear unconditionally
   * (e.g. starting a fresh generation, or unmount).
   */
  const clearGeneratePoll = (token?: number) => {
    if (pollRef.current && (token === undefined || token === pollTokenRef.current)) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  };

  const clearAdhocPoll = () => {
    if (adhocPollRef.current) {
      clearInterval(adhocPollRef.current);
      adhocPollRef.current = null;
    }
  };

  useEffect(
    () => () => {
      clearGeneratePoll();
      clearAdhocPoll();
    },
    [],
  );

  /** The job has ended. Only the recommendation itself tells whether it produced advice. */
  const finishGenerate = async (token: number, recommendationId?: string) => {
    const latest = await fetchTodayView();
    if (genTokenRef.current !== token) return;
    clearGeneratePoll(token);
    const key = todayQueryKey(currentProfileDay(queryClient).day);
    void queryClient.cancelQueries({ queryKey: key });
    queryClient.setQueryData(key, latest);
    const unfinishedState = unfinishedAnalysis(latest.raw as ActivityRecommendationApi | null);
    if (unfinishedState === 'running') {
      // The panel follows the analysis on the server from here.
      setGenState('idle');
      return;
    }
    const isOlderAdvice = recommendationId != null && latest.recommendationId !== recommendationId;
    if (unfinishedState === 'failed' || !latest.recommendationId || isOlderAdvice) {
      hapticError();
      setGenState('error');
      setGenError(t('The analysis didn’t finish. Try again.'));
      return;
    }
    lastFeedbackRef.current = null;
    setGenState('idle');
    setRefineDraft((key) => key + 1);
  };

  const onGenerate = async (userFeedback?: string) => {
    if (genState === 'generating' || generateMutation.isPending || adhocBusy) return;
    clearGeneratePoll();
    // New generation epoch — any in-flight tick from a prior generation will see
    // its captured token no longer matches this and will no-op instead of acting
    // on stale data or clearing this generation's interval.
    const myToken = ++genTokenRef.current;
    statusFailRef.current = 0;
    setGenState('generating');
    refreshAllowances();
    setGenError(null);
    try {
      const trimmed = userFeedback?.trim() || undefined;
      lastFeedbackRef.current = { day: athleteDay, text: trimmed };
      const res = await generateMutation.mutateAsync(trimmed);
      setRefineOpen(false);
      if (res.jobId) {
        let attempts = 0;
        const maxAttempts = 30;
        // One check at a time: a late second answer would end the generation twice.
        let checking = false;
        pollTokenRef.current = myToken;
        pollRef.current = setInterval(() => {
          void (async () => {
            attempts++;
            if (checking) return;
            checking = true;
            try {
              const status = await fetchRecommendationStatus(res.jobId);
              // A newer generation may have started while this fetch was in flight
              // (or between when this tick fired and this point) — if so, this
              // result is stale: don't touch genState or clear the newer interval.
              if (genTokenRef.current !== myToken) return;
              statusFailRef.current = 0;
              if (!status.isRunning) {
                await finishGenerate(myToken, res.recommendationId);
              } else if (attempts >= maxAttempts) {
                clearGeneratePoll(myToken);
                hapticError();
                setGenState('error');
                setGenError(t('That took too long. Try again, or continue in Coach Watts.'));
              }
            } catch {
              if (genTokenRef.current !== myToken) return;
              statusFailRef.current += 1;
              if (statusFailRef.current >= 3 || attempts >= maxAttempts) {
                clearGeneratePoll(myToken);
                hapticError();
                setGenState('error');
                setGenError(t('Couldn’t check generation status. Try again shortly.'));
              }
            } finally {
              checking = false;
            }
          })();
        }, 2500);
      } else {
        await finishGenerate(myToken, res.recommendationId);
      }
    } catch (err: unknown) {
      hapticError();
      refreshAllowances();
      const quota = parseQuotaError(err, 'READINESS_RECOMMENDATION');
      if (quota) {
        setGenState('quota');
        setGenQuota(quota);
      } else {
        setGenState('error');
        setGenError(
          friendlyError(err, t('Something went wrong. Try again, or continue in Coach Watts.')),
        );
      }
    }
  };

  const { showCachedOffline, lastUpdatedLabel } = useOfflineCached({
    data,
    isError,
    dataUpdatedAt,
  });

  useEffect(() => {
    void syncTodayWidget(data, profileQuery.data?.timezone);
  }, [data, profileQuery.data?.timezone]);

  const onAccept = async () => {
    if (!data?.recommendationId || !data.canAccept || actionsBusy) return;
    setActionError(null);
    try {
      const { structureGeneration, plannedId } = await acceptMutation.mutateAsync(
        data.recommendationId,
      );
      hapticSuccess();
      setDetailOpen(false);
      if (structureGeneration === 'failed' && plannedId) offerStructure(plannedId);
    } catch (err) {
      hapticError();
      if (httpStatus(err) === 409) setDetailOpen(false);
      setActionError(friendlyError(err, t('Accept failed')));
    }
  };

  const openRefine = () => {
    // An older failure of the analysis is not about this sheet.
    if (genState === 'error') setGenState('idle');
    setRefineOpen(true);
  };

  const closeRefine = () => {
    setRefineOpen(false);
    if (genState === 'error') setGenState('idle');
  };

  const closeAdhoc = () => {
    setAdhocOpen(false);
    if (adhocState === 'error') setAdhocState('idle');
  };

  /** Ids of today's planned workouts, fresh from the server; null when they did not load. */
  const loadPlannedTodayIds = async (): Promise<string[] | null> => {
    const result = await upcomingQuery.refetch();
    if (!result.isSuccess) return null;
    const today = athleteDay;
    return result.data.filter((item) => localDateKey(item.date) === today).map((item) => item.id);
  };

  const failAdhoc = (message: string | null, unconfirmed = false) => {
    clearAdhocPoll();
    hapticError();
    setAdhocState('error');
    setAdhocUnconfirmed(unconfirmed);
    setAdhocError(message);
  };

  const onAdhocSubmit = async (payload: AdHocWorkoutRequest) => {
    clearAdhocPoll();
    if (adhocBusy || generatingBusy) return;
    adhocFailRef.current = 0;
    setAdhocState('generating');
    refreshAllowances();
    setAdhocError(null);
    try {
      const priorIds = await loadPlannedTodayIds().catch(() => null);
      const res = await adhocMutation.mutateAsync(payload);
      setAdhocOpen(false);
      let attempts = 0;
      const maxAttempts = 30;
      let checking = false;
      clearAdhocPoll();
      adhocPollRef.current = setInterval(() => {
        void (async () => {
          attempts++;
          if (checking) return;
          checking = true;
          try {
            const job = res.jobId ? await fetchAdHocGenerateStatus(res.jobId) : null;
            let created = Boolean(job?.plannedWorkoutId) || job?.status === 'completed';
            if (!created && !job?.status && !job?.isRunning) {
              // Older servers don't say how the job ended: a new workout in the plan does.
              const ids = await loadPlannedTodayIds();
              created = priorIds != null && Boolean(ids?.some((id) => !priorIds.includes(id)));
            }
            adhocFailRef.current = 0;

            if (created) {
              clearAdhocPoll();
              setAdhocState('idle');
              setAdhocDraft((key) => key + 1);
              void invalidatePlannedWorkoutCaches(queryClient);
              hapticSuccess();
            } else if (job?.status === 'failed') {
              failAdhoc(null);
            } else if (job && !job.isRunning) {
              failAdhoc(
                t(
                  'We can’t tell whether your workout was created. Check your upcoming workouts before you try again.',
                ),
                true,
              );
            } else if (attempts >= maxAttempts) {
              failAdhoc(t('That took too long. Try again, or continue in Coach Watts.'), true);
            }
          } catch {
            adhocFailRef.current += 1;
            if (adhocFailRef.current >= 3 || attempts >= maxAttempts) {
              failAdhoc(t('Couldn’t check generation status. Try again shortly.'), true);
            }
          } finally {
            checking = false;
          }
        })();
      }, 2500);
    } catch (err: unknown) {
      refreshAllowances();
      const quota = parseQuotaError(err, 'WORKOUT_GENERATION');
      if (quota) {
        clearAdhocPoll();
        hapticError();
        setAdhocState('quota');
        setAdhocQuota(quota);
      } else {
        failAdhoc(friendlyError(err, t('Couldn’t start ad-hoc workout generation.')));
      }
    }
  };

  const openWeb = async () => {
    await openInstanceWeb(instanceUrl, '/');
  };

  const [manualRefreshing, setManualRefreshing] = useState(false);

  const onRefresh = async () => {
    setManualRefreshing(true);
    try {
      await Promise.all([
        refetch(),
        refetchRecovery(),
        upcomingQuery.refetch(),
        recentQuery.refetch(),
        profileQuery.refetch(),
        dailyCheckinQuery.refetch(),
        queryClient.invalidateQueries({ queryKey: ACTIVITY_GLANCE_WORKOUTS_KEY }),
        queryClient.invalidateQueries({ queryKey: ACTIVITY_GLANCE_PLANNED_KEY }),
        queryClient.invalidateQueries({ queryKey: PLAN_PROPOSAL_QUERY_KEY }),
        queryClient.invalidateQueries({ queryKey: DASHBOARD_PROFILE_KEY }),
        queryClient.invalidateQueries({ queryKey: ['wellness'] }),
        queryClient.invalidateQueries({ queryKey: pmcQueryKey(90) }),
        queryClient.invalidateQueries({ queryKey: monthlyComparisonQueryKey('all') }),
        queryClient.invalidateQueries({ queryKey: ['stats', 'monthly-comparison'] }),
        ...(nutritionEnabled ? [nutritionQuery.refetch()] : []),
      ]);
    } finally {
      setManualRefreshing(false);
    }
  };

  // Not over an open sheet: at midnight the new day loads, and its text would be lost.
  if (isLoading && !data && !refineOpen && !adhocOpen) {
    return (
      <SafeAreaView
        testID="today-screen"
        edges={{ top: true }}
        style={{ flex: 1, backgroundColor: theme.surface }}
      >
        <SkeletonScreen>
          <View className="content-column flex-1 bg-surface px-6 pt-4">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="mt-2 h-7 w-48" />
            <Skeleton className="mt-6 h-44 rounded-2xl" />
            <View className="mt-4 flex-row gap-2">
              <Skeleton className="h-14 flex-1" />
              <Skeleton className="h-14 flex-1" />
              <Skeleton className="h-14 flex-1" />
            </View>
            <Skeleton className="mt-6 h-12 rounded-xl" />
            <Skeleton className="mt-3 h-12 rounded-xl" />
          </View>
        </SkeletonScreen>
      </SafeAreaView>
    );
  }

  const dateLabel = localDateFromYmd(athleteDay).toLocaleDateString(dateLocale(), {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  });

  const hasRecommendation = Boolean(data?.recommendationId);
  const planned = data?.plannedWorkout ?? null;
  const hardError = isError && !data;
  const plannedOnlyHero = !hardError && !hasRecommendation && Boolean(planned);
  const emptyNoDecision = !hardError && !hasRecommendation && !planned;
  const heroTone = heroToneForAction(data?.action);
  const heroToneClasses = HERO_TONE_CLASSES[heroTone];
  const recommendationDetail = mapRecommendationDetail(
    (data?.raw as ActivityRecommendationApi | null | undefined) ?? null,
  );
  const unfinished = unfinishedAnalysis(data?.raw as ActivityRecommendationApi | null | undefined);
  // What this screen started comes first; otherwise show how the server's own analysis stands.
  const panelState =
    genState !== 'idle' || !unfinished
      ? genState
      : unfinished === 'running'
        ? 'generating'
        : 'error';
  const showGeneratePanel =
    (!showFinishSetup && emptyNoDecision) ||
    unfinished !== null ||
    (hasRecommendation && genState !== 'idle');
  const moreActions: MoreAction[] = [
    { key: 'details', label: t('View details'), onPress: () => setDetailOpen(true) },
    ...(planned
      ? [
          {
            key: 'workout',
            label: t('View workout details'),
            onPress: () => openPlannedWorkout(planned.id),
          },
        ]
      : []),
    { key: 'coach', label: t('Discuss with Coach'), onPress: openDiscussWithCoach },
    { key: 'adhoc', label: t('Generate ad-hoc workout'), onPress: () => setAdhocOpen(true) },
  ];

  return (
    <SafeAreaView
      testID="today-screen"
      edges={{ top: true }}
      style={{ flex: 1, backgroundColor: theme.surface }}
    >
      <ScrollView
        className="flex-1 bg-surface"
        contentContainerClassName="content-column px-6 pt-4"
        contentContainerStyle={{ paddingBottom: tabBottomPad }}
        refreshControl={
          <RefreshControl
            refreshing={manualRefreshing}
            onRefresh={() => void onRefresh()}
            tintColor={theme.brandOnSurface}
          />
        }
      >
        <EnterSection order={0}>
          <View className="flex-row items-center justify-between gap-3">
            <View className="min-w-0 flex-1">
              <Text className="text-sm text-text-muted">{dateLabel}</Text>
              <AnimatedPressable
                testID="today-greeting-name"
                accessibilityRole="button"
                accessibilityLabel={
                  athleteName
                    ? t('{greetingPhrase}, {greetingName}. Open athlete profile', {
                        greetingPhrase,
                        greetingName: athleteName,
                      })
                    : t('{greetingPhrase}. Open athlete profile', { greetingPhrase })
                }
                hitSlop={8}
                className="mt-1 self-start active:opacity-70"
                onPress={() => {
                  hapticLight();
                  router.push(APP_HREFS.athlete as Href);
                }}
              >
                <Text
                  accessibilityRole="header"
                  className="text-2xl font-semibold text-text-primary"
                >
                  {greetingPhrase}
                  {athleteName ? (
                    <>
                      {greetingComma()}
                      <Text className="text-brand">{athleteName}</Text>
                    </>
                  ) : null}
                </Text>
              </AnimatedPressable>
            </View>
            <View className="flex-row items-center gap-2.5">
              <AnimatedPressable
                accessibilityRole="button"
                accessibilityLabel={t('Log recovery event')}
                hitSlop={8}
                className="h-11 w-11 shrink-0 items-center justify-center rounded-full border border-border bg-card"
                onPress={() => router.push(APP_HREFS.recoveryEvent as Href)}
              >
                <AppIcon name="first-aid" size={18} tintColor={theme.recoveryOnSurface} />
              </AnimatedPressable>
              {nutritionEnabled ? (
                <AnimatedPressable
                  accessibilityRole="button"
                  accessibilityLabel={t('Scan meal photo')}
                  hitSlop={8}
                  className="h-11 w-11 shrink-0 items-center justify-center rounded-full border border-border bg-card"
                  onPress={() =>
                    router.push({
                      pathname: APP_HREFS.log,
                      params: { action: 'camera', t: String(Date.now()) },
                    } as Href)
                  }
                >
                  <AppIcon name="camera" size={18} tintColor={theme.brandOnSurface} />
                </AnimatedPressable>
              ) : null}
            </View>
          </View>
        </EnterSection>

        {showFinishSetup ? (
          <EnterSection order={0}>
            <View className="mt-4">
              <FinishSetupCard />
            </View>
          </EnterSection>
        ) : null}

        <OfflineBanner visible={showCachedOffline} lastUpdatedLabel={lastUpdatedLabel} />

        {hardError ? (
          <View className="mt-6 rounded-xl border border-danger/40 bg-tint-error p-4">
            <Text className="text-base text-danger">
              {friendlyError(error, t('Could not load today'))}
            </Text>
            <Pressable
              accessibilityRole="button"
              className="mt-3"
              hitSlop={8}
              onPress={() => void refetch()}
            >
              <Text className="font-semibold text-brand">{t('Retry')}</Text>
            </Pressable>
          </View>
        ) : null}

        <PlanProposalCard />

        <AnalysisReadyCard recent={recentQuery.data} />

        {!showFinishSetup && !checkinCompleted ? (
          <EnterSection order={1}>
            <Pressable
              testID="daily-checkin"
              accessibilityRole="button"
              accessibilityLabel={t('Do Quick Daily Coach Check-In')}
              className="mt-6 py-1 active:opacity-80"
              onPress={() => router.push(APP_HREFS.dailyCheckin as Href)}
            >
              <Text className="text-xs font-semibold uppercase tracking-wide text-brand">
                {t('Coach Check-In')}
              </Text>
              <View className="mt-1 flex-row items-center justify-between">
                <Text
                  accessibilityRole="header"
                  className="text-xl font-semibold text-text-primary"
                >
                  {t('Daily Coach Check-In')}
                </Text>
                <AppIcon name="caret-right" size={16} tintColor={theme.brandOnSurface} />
              </View>
              <Text className="mt-1.5 text-sm leading-5 text-text-muted">
                {t('Coach has questions prepared to adjust today’s recommendation.')}
              </Text>
            </Pressable>
          </EnterSection>
        ) : null}

        {showGeneratePanel ? (
          <AnalyzeReadinessPanel
            state={panelState}
            errorMessage={genError ?? t('The analysis didn’t finish. Try again.')}
            quotaInfo={genQuota}
            generatingPending={generateMutation.isPending}
            onAnalyze={() => {
              const last = lastFeedbackRef.current;
              void onGenerate(last?.day === athleteDay ? last.text : undefined);
            }}
            onOpenWeb={() => void openWeb()}
            onDismissQuota={() => {
              generateMutation.reset();
              setGenState('idle');
              setGenError(null);
              setGenQuota(null);
              setActionError(null);
            }}
            onAdhoc={!showFinishSetup && emptyNoDecision ? () => setAdhocOpen(true) : undefined}
            adhocDisabled={actionsBusy}
          />
        ) : null}

        {adhocState === 'generating' ? (
          <View className="mt-6 items-center rounded-2xl border border-border bg-card p-5">
            <Text className="text-base font-semibold text-text-primary">
              {t('Generating workout…')}
            </Text>
            <Text className="mt-1 text-center text-sm leading-5 text-text-muted">
              {t('AI is designing your session for today')}
            </Text>
          </View>
        ) : null}

        {adhocState === 'quota' ? (
          <QuotaLimitCard
            className="mt-6"
            info={adhocQuota ?? { feature: 'WORKOUT_GENERATION' }}
            surface="today_adhoc"
            onDismiss={() => {
              clearAdhocPoll();
              adhocMutation.reset();
              setAdhocState('idle');
              setAdhocError(null);
              setAdhocQuota(null);
              setActionError(null);
            }}
          />
        ) : null}

        {adhocState === 'error' ? (
          <View className="mt-6 rounded-2xl border border-danger/40 bg-tint-error p-5">
            <Text accessibilityRole="header" className="text-lg font-semibold text-text-primary">
              {adhocUnconfirmed ? t('Workout not confirmed') : t('Couldn’t generate workout')}
            </Text>
            <Text className="mt-2 text-sm leading-5 text-danger">
              {adhocError || t('Something went wrong. Try again, or continue in Coach Watts.')}
            </Text>
            <View className="mt-5 gap-3">
              <Button
                label={t('Try again')}
                onPress={() => {
                  clearAdhocPoll();
                  setAdhocState('idle');
                  setAdhocOpen(true);
                }}
                disabled={actionsBusy}
              />
              <Button
                label={t('Open Coach Watts')}
                variant="secondary"
                onPress={() => void openWeb()}
              />
              <Button
                label={t('Dismiss')}
                variant="secondary"
                onPress={() => {
                  clearAdhocPoll();
                  setAdhocState('idle');
                }}
              />
            </View>
          </View>
        ) : null}

        {hasRecommendation ? (
          <EnterSection order={1}>
            <View className="mt-6">
              <View className="flex-row items-center">
                <Text
                  accessibilityRole="header"
                  className="text-xs uppercase tracking-wide text-text-muted"
                >
                  {t('Today’s call')}
                </Text>
                {data!.confidence != null ? (
                  <ConfidenceDots confidence={data!.confidence} fillClass={heroToneClasses.fill} />
                ) : null}
              </View>
              <View
                testID="today-recommendation"
                className={`mt-3 rounded-2xl border border-l-4 border-border ${heroToneClasses.accent} bg-card p-5`}
              >
                <Text className={`text-2xl font-semibold ${heroToneClasses.kicker}`}>
                  {data!.actionLabel}
                </Text>
                {data!.rationale ? (
                  <Text className="mt-3 text-base leading-6 text-text-body">{data!.rationale}</Text>
                ) : null}
                {data!.modificationSummary && !data!.userAccepted ? (
                  <Text className="mt-3 text-sm text-text-muted">
                    {t('Proposed change: {modificationSummary}', {
                      modificationSummary: data!.modificationSummary,
                    })}
                  </Text>
                ) : null}
              </View>
              {!showFinishSetup ? <FuelStateDecisionLink /> : null}
            </View>
          </EnterSection>
        ) : null}

        {plannedOnlyHero && planned ? (
          <EnterSection order={1}>
            <PlannedSummaryCard planned={planned} hero />
            {!showFinishSetup ? <FuelStateDecisionLink /> : null}
          </EnterSection>
        ) : null}

        {hasRecommendation && planned ? (
          <EnterSection order={2}>
            <PlannedSummaryCard planned={planned} />
          </EnterSection>
        ) : null}

        {actionError ? (
          <Text accessibilityLiveRegion="polite" className="mt-4 text-sm text-danger">
            {actionError}
          </Text>
        ) : null}

        {hasRecommendation ? (
          <EnterSection order={3}>
            <View className="mt-4 gap-3">
              {data?.userAccepted ? (
                planned ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('Accepted — view workout')}
                    className="flex-row items-center justify-center gap-2 rounded-xl border border-border-strong bg-card px-4 py-3.5 active:opacity-70"
                    onPress={() => openPlannedWorkout(planned.id)}
                  >
                    <AppIcon name="check" size={16} tintColor={theme.successOnSurface} />
                    <Text className="text-base font-semibold text-success">
                      {t('Accepted — view workout')}
                    </Text>
                  </Pressable>
                ) : (
                  <View className="flex-row items-center justify-center gap-2 rounded-xl border border-border-strong bg-card px-4 py-3.5">
                    <AppIcon name="check" size={16} tintColor={theme.successOnSurface} />
                    <Text className="text-base font-semibold text-success">
                      {data.action === 'rest' ? t('Rest day accepted') : t('Accepted')}
                    </Text>
                  </View>
                )
              ) : data?.canAccept ? (
                <Button
                  testID="today-recommendation-accept"
                  label={data.action === 'rest' ? t('Accept rest day') : t('Accept recommendation')}
                  onPress={() => void onAccept()}
                  loading={acceptMutation.isPending}
                  disabled={actionsBusy}
                />
              ) : null}
              <View className="flex-row gap-3">
                <View className="flex-1">
                  <Button
                    variant="secondary"
                    label={t('Refine')}
                    onPress={openRefine}
                    disabled={actionsBusy}
                  />
                </View>
                <View className="flex-1">
                  <Button
                    testID="today-recommendation-more"
                    variant="secondary"
                    label={t('More')}
                    onPress={() => setMoreOpen(true)}
                    disabled={actionsBusy}
                  />
                </View>
              </View>
            </View>
          </EnterSection>
        ) : null}

        {plannedOnlyHero && planned ? (
          <EnterSection order={2}>
            <View className="mt-4 gap-3">
              <View className="flex-row gap-3">
                <View className="flex-1">
                  <Button
                    label={t('Complete')}
                    onPress={() => {
                      Alert.alert(
                        t('Mark complete?'),
                        t('This marks today’s planned session as completed.'),
                        [
                          { text: t('Cancel'), style: 'cancel' },
                          {
                            text: t('Complete'),
                            onPress: () => {
                              setActionError(null);
                              completePlannedMutation.mutate(undefined, {
                                onError: (err) =>
                                  setActionError(
                                    friendlyError(err, t('Failed to complete workout')),
                                  ),
                                onSuccess: () => hapticSuccess(),
                              });
                            },
                          },
                        ],
                      );
                    }}
                    loading={completePlannedMutation.isPending}
                    disabled={
                      actionsBusy ||
                      planned.settledLabel != null ||
                      completePlannedMutation.isPending ||
                      skipPlannedMutation.isPending
                    }
                  />
                </View>
                <View className="flex-1">
                  <Button
                    variant="secondary"
                    label={t('Skip')}
                    onPress={() => {
                      Alert.alert(
                        t('Skip this workout?'),
                        t('This marks today’s planned session as skipped.'),
                        [
                          { text: t('Cancel'), style: 'cancel' },
                          {
                            text: t('Skip'),
                            style: 'destructive',
                            onPress: () => {
                              setActionError(null);
                              skipPlannedMutation.mutate(undefined, {
                                onError: (err) =>
                                  setActionError(friendlyError(err, t('Failed to skip workout'))),
                                onSuccess: () => hapticSuccess(),
                              });
                            },
                          },
                        ],
                      );
                    }}
                    loading={skipPlannedMutation.isPending}
                    disabled={
                      actionsBusy ||
                      planned.settledLabel != null ||
                      completePlannedMutation.isPending ||
                      skipPlannedMutation.isPending
                    }
                  />
                </View>
              </View>
              <Button
                variant="secondary"
                label={t('View workout details')}
                onPress={() => openPlannedWorkout(planned.id)}
                disabled={actionsBusy}
              />
              <Button
                variant="secondary"
                label={t('Generate Ad-Hoc Workout')}
                onPress={() => setAdhocOpen(true)}
                disabled={actionsBusy}
              />
              <AllowanceHint feature="WORKOUT_GENERATION" />
            </View>
          </EnterSection>
        ) : null}

        {showConnectDeviceCue ? (
          <EnterSection order={4}>
            <View className="mt-4">
              <Button
                variant="secondary"
                label={t('Connect a device')}
                onPress={() => router.push(APP_HREFS.settingsConnectedApps as Href)}
              />
            </View>
          </EnterSection>
        ) : null}

        {!showFinishSetup ? (
          <>
            {/* Secondary glances — each section owns its own label (no empty "Context" kicker). */}
            <NutritionGlance />

            <EnterSection order={5}>
              <WellnessSection
                recoveryItems={activeRecovery}
                recoveryError={recoveryError}
                recoveryErrorMessage={friendlyError(
                  recoveryErr,
                  t('Couldn’t load recovery events'),
                )}
                onRetryRecovery={() => void refetchRecovery()}
              />
            </EnterSection>

            {/* No entering animation here: these glances swap fixed-height skeletons for
async-loaded content, and a layout animation on the shared wrapper leaves
stale measurements (sections overlapping — issue 058). */}
            <View>
              <TrainingLoadGlance />
              <MonthlyProgressGlance />
              <WeekGlanceStrip timeZone={profileQuery.data?.timezone} />
              <UpcomingEventsGlance />
              <ComingUpStrip excludePlannedId={planned?.id} />
              <RecentlyTeaser />
            </View>
          </>
        ) : null}
      </ScrollView>

      <RecommendationDetailSheet
        visible={detailOpen}
        detail={recommendationDetail}
        recoveryItems={activeRecovery}
        accepting={acceptMutation.isPending}
        onClose={() => setDetailOpen(false)}
        onAccept={() => void onAccept()}
      />
      <RefineRecommendationSheet
        key={`refine-${refineDraft}`}
        visible={refineOpen}
        submitting={generatingBusy}
        error={sheetError(genState, genError, genQuota)}
        onClose={closeRefine}
        onSubmit={(feedback) => void onGenerate(feedback)}
      />
      <CreateAdHocWorkoutSheet
        key={`adhoc-${adhocDraft}`}
        visible={adhocOpen}
        submitting={adhocBusy}
        error={sheetError(adhocState, adhocError, adhocQuota)}
        onClose={closeAdhoc}
        onSubmit={(payload) => void onAdhocSubmit(payload)}
      />
      <MoreActionsSheet
        visible={moreOpen}
        actions={moreActions}
        onClose={() => setMoreOpen(false)}
      />
    </SafeAreaView>
  );
}
