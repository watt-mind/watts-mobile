/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md · designed-as-app
 * pre-emit critique: P5 H5 E5 S4 R5 V4 — goal → days → volume → sports → timeline → approach
 */
import { useAnnounce } from '@/src/hooks/useAnnounce';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Text, TextInput, View } from 'react-native';

import { friendlyError } from '@/src/api/errors';
import { AnimatedPressable } from '@/src/components/AnimatedPressable';
import { Button } from '@/src/components/Button';
import { Skeleton } from '@/src/components/Skeleton';
import { SportIcon } from '@/src/components/SportIcon';
import { localDateKey, localDateYmd, nextMondayYmd } from '@/src/lib/date';
import { invalidatePlannedWorkoutCaches } from '@/src/features/activity/plannedCaches';
import { useGoalsQuery, usePrimaryGoalQuery } from '@/src/features/goals/useGoals';
import { hapticError, hapticLight, hapticSuccess } from '@/src/lib/haptics';
import { blockTypeColor } from '@/src/theme/colors';
import { useThemeColors } from '@/src/theme/useThemeColors';

import { parseQuotaError } from '@/src/features/subscriptions/quota';

import {
  activatePlan,
  changeDraft,
  extractFirstWeekPreview,
  fetchActivePlan,
  fetchAvailability,
  fetchDraftPlan,
  fetchNewerPlan,
  fetchPlan,
  generateFirstWeekPreview,
  initializePlan,
  PlanConflictError,
  saveAvailability,
} from './api';
import { formatDayChipLabel, humanizeBlockType } from './formatPlanCopy';
import {
  clampDurationWeeks,
  clampVolumeHours,
  defaultSelectedGoalId,
  DURATION_WEEK_CHIPS,
  formatGenerateProgress,
  isPlanSpanValid,
  addWeeksToYmd,
  mapPhaseGlance,
  mergeAvailability,
  PLAN_STRATEGY_OPTIONS,
  planWeeksThrough,
  type PhaseGlance,
  type PlanEndMode,
  recommendStrategy,
  RECOVERY_RHYTHM_OPTIONS,
  resolvePlanEndDateYmd,
  STARTING_PHASE_OPTIONS,
  trainingDaysOf,
  VOLUME_HOUR_CHIPS,
  volumePreferenceFromHours,
} from './planGeneratorHelpers';
import { followActivation } from './usePlans';
import { StrategySparkline } from './StrategySparkline';
import type {
  PlanInitializeResult,
  PlannedWorkoutPreview,
  PlanStrategy,
  StartingPhase,
} from './types';
import { t } from '@/src/i18n';
import { humanizeWorkoutType } from '@/src/lib/humanizeWorkoutType';

const DAY_LABELS = [t('Sun'), t('Mon'), t('Tue'), t('Wed'), t('Thu'), t('Fri'), t('Sat')];
const SPORTS = [
  { id: 'Ride', label: t('Ride') },
  { id: 'Run', label: t('Run') },
  { id: 'Swim', label: t('Swim') },
  { id: 'Gym', label: t('Strength') },
];

const FORM_STEPS = ['goal', 'days', 'volume', 'sports', 'timeline', 'approach'] as const;
type FormStep = (typeof FORM_STEPS)[number];
type LastAction = 'generate' | 'preview' | 'activate';

const DEFAULT_TRAINING_DAYS = [1, 3, 5];
const AVAILABILITY_QUERY_KEY = ['plans', 'availability'] as const;
const DRAFT_QUERY_KEY = ['plans', 'draft'] as const;

type DayChanges = Partial<Record<number, boolean>>;

/** The saved training days, or the usual ones without any, with the changes of the athlete. */
function applyDayChanges(savedDays: number[], changes: DayChanges): number[] {
  const base = savedDays.length > 0 ? savedDays : DEFAULT_TRAINING_DAYS;
  return DAY_LABELS.map((_, day) => day).filter((day) => changes[day] ?? base.includes(day));
}

type Props = {
  /** Preferred default when multiple goals exist (activation primary / host). */
  preferredGoalId?: string | null;
  /** @deprecated use preferredGoalId */
  goalId?: string | null;
  onActivated: (planId: string) => void | Promise<void>;
  onGenerateStart?: () => void;
  onCreateGoal?: () => void;
  /** Way out for a host that requires a plan, offered when the allowance blocks activating one. */
  onContinueWithoutPlan?: () => void;
};

function stepIndex(step: FormStep): number {
  return FORM_STEPS.indexOf(step) + 1;
}

function ChipRow<T extends string | number>({
  options,
  value,
  onChange,
  testIDPrefix,
}: {
  options: { id: T; label: string; hint?: string }[];
  value: T;
  onChange: (id: T) => void;
  testIDPrefix?: string;
}) {
  const selected = options.find((o) => o.id === value);
  return (
    <View>
      <View className="flex-row flex-wrap gap-2">
        {options.map((opt) => {
          const isSelected = opt.id === value;
          return (
            <AnimatedPressable
              key={String(opt.id)}
              testID={testIDPrefix ? `${testIDPrefix}-${opt.id}` : undefined}
              onPress={() => {
                hapticLight();
                onChange(opt.id);
              }}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityState={{ selected: isSelected }}
              accessibilityHint={opt.hint}
              className={`rounded-xl border px-3 py-2 ${
                isSelected ? 'border-brand bg-brand/15' : 'border-border bg-card'
              }`}
            >
              <Text
                className={`text-sm font-semibold ${
                  isSelected ? 'text-brand' : 'text-text-primary'
                }`}
              >
                {opt.label}
              </Text>
            </AnimatedPressable>
          );
        })}
      </View>
      {selected?.hint ? (
        <Text className="mt-2 text-sm text-text-muted">{selected.hint}</Text>
      ) : null}
    </View>
  );
}

function StepMeta({ step, label }: { step: FormStep; label?: string }) {
  return (
    <Text
      accessibilityRole="header"
      className="mb-3 text-xs font-semibold uppercase tracking-widest text-text-muted"
    >
      {t('Step {step} of {total}', { step: stepIndex(step), total: FORM_STEPS.length })}
      {label ? ` · ${label}` : ''}
    </Text>
  );
}

function BackLink({
  label,
  onPress,
  testID,
}: {
  label: string;
  onPress: () => void;
  testID?: string;
}) {
  return (
    <AnimatedPressable
      hitSlop={8}
      onPress={onPress}
      accessibilityRole="button"
      className="mb-1 self-start"
      testID={testID}
    >
      <Text className="text-sm font-semibold text-brand">{label}</Text>
    </AnimatedPressable>
  );
}

function LoadError({
  message,
  onRetry,
  testID,
}: {
  message: string;
  onRetry: () => void;
  testID: string;
}) {
  return (
    <View className="rounded-xl border border-danger/40 bg-tint-error p-3">
      <Text accessibilityLiveRegion="polite" className="text-sm text-danger">
        {message}
      </Text>
      <AnimatedPressable
        hitSlop={8}
        onPress={() => {
          hapticLight();
          onRetry();
        }}
        accessibilityRole="button"
        className="mt-2 self-start"
        testID={testID}
      >
        <Text className="text-sm font-semibold text-brand">{t('Retry')}</Text>
      </AnimatedPressable>
    </View>
  );
}

export function PlanGeneratorPanel({
  preferredGoalId,
  goalId,
  onActivated,
  onGenerateStart,
  onCreateGoal,
  onContinueWithoutPlan,
}: Props) {
  const theme = useThemeColors();
  const hostPreferredId = preferredGoalId ?? goalId ?? null;
  const goalsQuery = useGoalsQuery();
  const { refetch: refetchGoals } = goalsQuery;
  const primaryGoal = usePrimaryGoalQuery();
  const goals = useMemo(() => goalsQuery.data ?? [], [goalsQuery.data]);
  const goalIds = useMemo(() => goals.map((g) => g.id), [goals]);
  const defaultGoalId = useMemo(
    () => defaultSelectedGoalId(goalIds, hostPreferredId, primaryGoal.data?.id ?? null),
    [goalIds, hostPreferredId, primaryGoal.data?.id],
  );

  const [selectedGoalIdOverride, setSelectedGoalIdOverride] = useState<string | null>(null);
  const selectedGoalId =
    selectedGoalIdOverride && goalIds.includes(selectedGoalIdOverride)
      ? selectedGoalIdOverride
      : defaultGoalId;
  const queryClient = useQueryClient();
  const availabilityQuery = useQuery({
    queryKey: AVAILABILITY_QUERY_KEY,
    queryFn: fetchAvailability,
  });
  const savedDays = useMemo(
    () => trainingDaysOf(availabilityQuery.data ?? []),
    [availabilityQuery.data],
  );
  /** Kept apart from the saved days, which can still be refreshed. */
  const [dayChanges, setDayChanges] = useState<DayChanges>({});
  const days = useMemo(() => applyDayChanges(savedDays, dayChanges), [savedDays, dayChanges]);
  const draftQuery = useQuery({ queryKey: DRAFT_QUERY_KEY, queryFn: fetchDraftPlan });
  // Activation moves the start but not the weeks, so an old draft would begin in its middle.
  const draftStart = localDateKey(draftQuery.data?.plan?.startDate);
  const canResumeDraft =
    draftQuery.data != null && draftStart != null && draftStart > addWeeksToYmd(localDateYmd(), -1);

  const [volumeHours, setVolumeHours] = useState(6);
  const [sports, setSports] = useState<string[]>(['Ride']);
  const [strategy, setStrategy] = useState<PlanStrategy>('LINEAR');
  const [recoveryRhythm, setRecoveryRhythm] = useState(4);
  const [startingPhase, setStartingPhase] = useState<StartingPhase>('BASE');
  const [customInstructions, setCustomInstructions] = useState('');
  const [strategyRationale, setStrategyRationale] = useState<string | null>(null);
  const [startYmd, setStartYmd] = useState(() => localDateYmd());
  const [preferDurationEnd, setPreferDurationEnd] = useState(false);
  const [durationWeeks, setDurationWeeks] = useState(12);
  const [phase, setPhase] = useState<'form' | 'working' | 'preview'>('form');
  const [formStep, setFormStep] = useState<FormStep>('goal');
  const [planId, setPlanId] = useState<string | null>(null);
  const [activateStartYmd, setActivateStartYmd] = useState<string | null>(null);
  const [preview, setPreview] = useState<PlannedWorkoutPreview[]>([]);
  const [phases, setPhases] = useState<PhaseGlance[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useAnnounce(error);
  const [outOfAllowance, setOutOfAllowance] = useState(false);
  /** Another plan was created while this one was: replacing it takes a decision. */
  const [newerPlan, setNewerPlan] = useState<{ id?: string } | null>(null);
  const [lastAction, setLastAction] = useState<LastAction | null>(null);
  const [generateStartedAt, setGenerateStartedAt] = useState<number | null>(null);
  const [generateElapsedMs, setGenerateElapsedMs] = useState(0);
  const generateAbortRef = useRef<AbortController | null>(null);

  // Abort the first-week-preview poller (up to ~180s) when this panel unmounts — the athlete
  // may navigate away from plan creation mid-generate, and the poll must not keep running.
  useEffect(() => {
    return () => {
      generateAbortRef.current?.abort();
      generateAbortRef.current = null;
    };
  }, []);

  // Tick while generating so the working phase visibly progresses instead of
  // looking frozen for up to three minutes.
  useEffect(() => {
    if (phase !== 'working' || generateStartedAt == null) return;
    const timer = setInterval(() => {
      setGenerateElapsedMs(Date.now() - generateStartedAt);
    }, 1000);
    return () => clearInterval(timer);
  }, [phase, generateStartedAt]);

  useFocusEffect(
    useCallback(() => {
      void refetchGoals();
    }, [refetchGoals]),
  );

  const selectedGoal = useMemo(
    () => goals.find((g) => g.id === selectedGoalId) ?? null,
    [goals, selectedGoalId],
  );

  const endMode: PlanEndMode = selectedGoal?.planEndDateKey
    ? preferDurationEnd
      ? 'duration'
      : 'goal'
    : 'duration';

  const endYmd = useMemo(
    () =>
      resolvePlanEndDateYmd({
        mode: endMode,
        startYmd,
        goalEndYmd: selectedGoal?.planEndDateKey,
        durationWeeks,
      }),
    [endMode, startYmd, selectedGoal?.planEndDateKey, durationWeeks],
  );

  const endReady = Boolean(endYmd && isPlanSpanValid(startYmd, endYmd, endMode));

  const toggleDay = (d: number) => {
    hapticLight();
    setDayChanges((prev) => ({ ...prev, [d]: !days.includes(d) }));
  };
  const toggleSport = (id: string) => {
    hapticLight();
    setSports((prev) => {
      if (prev.includes(id)) return prev.length === 1 ? prev : prev.filter((x) => x !== id);
      return [...prev, id];
    });
  };

  const canGenerate = useMemo(
    () => Boolean(selectedGoalId) && days.length > 0 && sports.length > 0 && endReady,
    [selectedGoalId, days.length, sports.length, endReady],
  );

  const volumeBand =
    volumeHours <= 5
      ? t('lighter load')
      : volumeHours >= 10
        ? t('heavier load')
        : t('balanced load');

  const todayYmd = localDateYmd();
  const mondayYmd = nextMondayYmd();

  const showPlan = (draft: PlanInitializeResult, startsOn: string | null) => {
    setPlanId(draft.planId);
    setActivateStartYmd(startsOn);
    setPhases(mapPhaseGlance(draft.plan?.blocks));
    setPreview(extractFirstWeekPreview(draft));
  };

  /** Runs a step of plan creation in the working phase; `step` gets the signal of Cancel. */
  const runWorking = async (step: (signal: AbortSignal) => Promise<void>) => {
    setError(null);
    setNewerPlan(null);
    setBusy(true);
    setPhase('working');
    setGenerateStartedAt(Date.now());
    setGenerateElapsedMs(0);
    // Supersede any still-running generate (e.g. a fast Retry tap) before starting a new one.
    generateAbortRef.current?.abort();
    const controller = new AbortController();
    generateAbortRef.current = controller;
    try {
      await step(controller.signal);
    } catch (err) {
      // Whoever aborts (cancel, a superseding generate, unmount) owns the UI state from then on.
      if (controller.signal.aborted) return;
      setPhase('form');
      setFormStep('approach');
      setNewerPlan(err instanceof PlanConflictError ? { id: err.newerPlanId } : null);
      setError(friendlyError(err, t('Could not generate plan')));
      hapticError();
    } finally {
      if (generateAbortRef.current === controller) {
        generateAbortRef.current = null;
        setGenerateStartedAt(null);
        setBusy(false);
      }
    }
  };

  /** Hands a plan that is active already to the host. */
  const openActivePlan = async (id: string) => {
    void queryClient.invalidateQueries({ queryKey: DRAFT_QUERY_KEY });
    void invalidatePlannedWorkoutCaches(queryClient);
    await onActivated(id);
  };

  /** The reviewed draft was discarded or replaced elsewhere: back to the start of the form. */
  const dropDraft = (reason: PlanConflictError) => {
    queryClient.setQueryData(DRAFT_QUERY_KEY, null);
    void queryClient.invalidateQueries({ queryKey: DRAFT_QUERY_KEY });
    void invalidatePlannedWorkoutCaches(queryClient);
    setPlanId(null);
    setLastAction(null);
    setOutOfAllowance(false);
    setPhase('form');
    setFormStep('goal');
    setError(reason.message);
    hapticError();
  };

  /**
   * Fill in the draft's first week. The draft is usable without it, so a failure (such as
   * a used-up allowance) still leads to the review, where the plan can be activated.
   */
  const previewFirstWeek = async (draft: PlanInitializeResult, signal: AbortSignal) => {
    setLastAction('preview');
    try {
      const workouts = await generateFirstWeekPreview(draft, { signal });
      if (signal.aborted) return;
      setPreview(workouts);
      hapticSuccess();
    } catch (err) {
      if (signal.aborted) throw err;
      if (err instanceof PlanConflictError) {
        const { plan } = await fetchActivePlan();
        if (signal.aborted) return;
        if (plan?.id !== draft.planId) {
          dropDraft(err);
          return;
        }
        await openActivePlan(plan.id);
        Alert.alert(
          t('Your plan is already active'),
          t('It was activated in the meantime, so no preview was generated.'),
        );
        return;
      }
      const quotaReached = parseQuotaError(err, 'WORKOUT_GENERATION') != null;
      setOutOfAllowance(quotaReached);
      setError(
        `${friendlyError(err, t('Could not generate the first week'))} ${
          // Activating draws on the same allowance.
          quotaReached
            ? t('Your plan is saved, so you can activate it later.')
            : t('Your plan is saved, and you can activate it without the preview.')
        }`,
      );
      hapticError();
    }
    setPhase('preview');
  };

  /** Saves the schedule and creates the draft; null when cancelled before the server got to it. */
  const createDraft = async (goal: string, endDate: string, signal: AbortSignal) => {
    if (signal.aborted) return null;
    const hours = clampVolumeHours(volumeHours);
    // Saving replaces the whole schedule, so build on the one the server has now.
    const saved = await fetchAvailability();
    if (signal.aborted) return null;
    const daysNow = applyDayChanges(trainingDaysOf(saved), dayChanges);
    const schedule = mergeAvailability(saved, daysNow.length > 0 ? daysNow : days, sports);
    if (schedule) await saveAvailability(schedule);
    if (signal.aborted) return null;

    // The server replaces any earlier draft from here on, also when Cancel is tapped meanwhile.
    await queryClient.cancelQueries({ queryKey: DRAFT_QUERY_KEY });
    queryClient.setQueryData(DRAFT_QUERY_KEY, null);
    let result: PlanInitializeResult | null = null;
    try {
      result = await initializePlan({
        goalId: goal,
        startDate: startYmd,
        endDate,
        ...(endMode === 'duration' ? { durationWeeks: clampDurationWeeks(durationWeeks) } : {}),
        volumeHours: hours,
        volumePreference: volumePreferenceFromHours(hours),
        preferredActivityTypes: sports,
        strategy,
        recoveryRhythm,
        startingPhase,
        ...(customInstructions.trim() ? { customInstructions: customInstructions.trim() } : {}),
      });
      return result;
    } finally {
      // After an abort the athlete may even have signed out, so ask the server again.
      if (result && !signal.aborted) queryClient.setQueryData(DRAFT_QUERY_KEY, result);
      else void queryClient.invalidateQueries({ queryKey: DRAFT_QUERY_KEY });
    }
  };

  const onGenerate = async () => {
    setLastAction('generate');
    if (!selectedGoalId) {
      setError(t('Select a goal first, then generate.'));
      hapticError();
      return;
    }
    if (!endYmd || !isPlanSpanValid(startYmd, endYmd, endMode)) {
      setError(t('Pick a target date or duration of at least 4 weeks.'));
      hapticError();
      return;
    }
    onGenerateStart?.();
    await runWorking(async (signal) => {
      const result = await changeDraft(() => createDraft(selectedGoalId, endYmd, signal));
      if (!result || signal.aborted) return;
      showPlan(result, startYmd);
      await previewFirstWeek(result, signal);
    });
  };

  const onRetryPreview = async () => {
    if (!planId) return;
    // The week may have arrived after the last attempt gave up waiting.
    await runWorking(async (signal) => previewFirstWeek(await fetchPlan(planId), signal));
  };

  const resumeDraft = (draft: PlanInitializeResult) => {
    const start = localDateKey(draft.plan?.startDate);
    setError(null);
    setNewerPlan(null);
    setLastAction(null);
    showPlan(draft, start && start > localDateYmd() ? start : localDateYmd());
    setPhase('preview');
  };

  const onResumeDraft = () => {
    if (!draftQuery.data) return;
    hapticLight();
    resumeDraft(draftQuery.data);
  };

  const onLoadNewerPlan = async () => {
    hapticLight();
    setBusy(true);
    try {
      const newer = await fetchNewerPlan(newerPlan?.id);
      if (!newer) setError(t('Something went wrong'));
      else if (newer.plan?.status === 'ACTIVE') await openActivePlan(newer.planId);
      else resumeDraft(newer);
    } catch (err) {
      setError(friendlyError(err, t('Something went wrong')));
      hapticError();
    } finally {
      setBusy(false);
    }
  };

  /** The only way out of the working phase for the athlete — see the panel below. */
  const onCancelGenerate = () => {
    hapticLight();
    const controller = generateAbortRef.current;
    generateAbortRef.current = null;
    controller?.abort();
    setBusy(false);
    setGenerateStartedAt(null);
    setError(null);
    setPhase('form');
    setFormStep('approach');
  };

  const onActivate = async () => {
    if (!planId) return;
    setLastAction('activate');
    setBusy(true);
    setError(null);
    try {
      const activation = await activatePlan(planId, activateStartYmd ?? undefined);
      queryClient.setQueryData(DRAFT_QUERY_KEY, null);
      followActivation(queryClient, activation);
      await invalidatePlannedWorkoutCaches(queryClient);
      hapticSuccess();
      await onActivated(planId);
    } catch (err) {
      if (err instanceof PlanConflictError) {
        dropDraft(err);
        return;
      }
      setOutOfAllowance(parseQuotaError(err, 'WORKOUT_GENERATION') != null);
      setError(friendlyError(err, t('Could not activate plan')));
      hapticError();
    } finally {
      setBusy(false);
    }
  };

  const onRetry = () => {
    hapticLight();
    if (lastAction === 'activate') {
      void onActivate();
      return;
    }
    if (lastAction === 'preview') {
      void onRetryPreview();
      return;
    }
    void onGenerate();
  };

  const goalsLoading = goalsQuery.isLoading && goals.length === 0;
  const goalsMissing = !goalsLoading && !goalsQuery.data;
  const daysLoading = availabilityQuery.isLoading;
  const daysMissing = !daysLoading && !availabilityQuery.data;

  return (
    <View testID="plan-generator" className="gap-4">
      {error ? (
        <View className="rounded-xl border border-danger/40 bg-tint-error p-3">
          <Text accessibilityLiveRegion="polite" className="text-sm text-danger">
            {error}
          </Text>
          {newerPlan ? (
            <>
              <AnimatedPressable
                hitSlop={8}
                onPress={() => void onLoadNewerPlan()}
                disabled={busy}
                accessibilityRole="button"
                className="mt-2 self-start"
                testID="plan-generator-load-newer"
              >
                <Text className="text-sm font-semibold text-brand">{t('Load the newer plan')}</Text>
              </AnimatedPressable>
              <AnimatedPressable
                hitSlop={8}
                onPress={() => {
                  hapticLight();
                  void onGenerate();
                }}
                disabled={busy}
                accessibilityRole="button"
                className="mt-3 self-start"
                testID="plan-generator-replace-newer"
              >
                <Text className="text-sm font-semibold text-brand">
                  {t('Replace it with a new plan')}
                </Text>
              </AnimatedPressable>
            </>
          ) : lastAction ? (
            <AnimatedPressable
              hitSlop={8}
              onPress={onRetry}
              accessibilityRole="button"
              accessibilityLabel={t('Retry')}
              className="mt-2 self-start"
              testID="plan-generator-retry"
            >
              <Text className="text-sm font-semibold text-brand">{t('Retry')}</Text>
            </AnimatedPressable>
          ) : null}
          {outOfAllowance && onContinueWithoutPlan ? (
            <AnimatedPressable
              hitSlop={8}
              onPress={onContinueWithoutPlan}
              accessibilityRole="button"
              className="mt-3 self-start"
              testID="plan-generator-continue-without-plan"
            >
              <Text className="text-sm font-semibold text-brand">
                {t('Continue without a plan')}
              </Text>
            </AnimatedPressable>
          ) : null}
        </View>
      ) : null}

      {phase === 'working'
        ? (() => {
            const progress = formatGenerateProgress(generateElapsedMs);
            return (
              <View className="gap-3 py-2" testID="plan-generator-working">
                <View className="flex-row items-center justify-between gap-2">
                  <Text className="shrink text-sm text-text-primary">
                    {t('Generating your first week…')}
                  </Text>
                  <Text
                    className="text-sm text-text-muted"
                    accessibilityLabel={t('Elapsed {elapsedLabel}', {
                      elapsedLabel: progress.elapsedLabel,
                    })}
                  >
                    {progress.elapsedLabel}
                  </Text>
                </View>
                <Text className="text-sm text-text-muted">{progress.hint}</Text>
                <Skeleton className="h-16 rounded-xl" />
                <Skeleton className="h-16 rounded-xl" />
                <Skeleton className="h-16 rounded-xl" />
                <Button
                  label={t('Cancel and go back')}
                  variant="secondary"
                  onPress={onCancelGenerate}
                  haptic={false}
                  testID="plan-generator-cancel"
                />
              </View>
            );
          })()
        : null}

      {phase === 'form' && formStep === 'goal' ? (
        <>
          {canResumeDraft ? (
            <View
              testID="plan-generator-draft"
              className="gap-3 rounded-xl border border-brand/40 bg-card p-4"
            >
              <Text className="text-sm text-text-primary">
                {t('You have a plan that isn’t active yet. Creating a new one replaces it.')}
              </Text>
              <Button
                label={t('Continue with my draft')}
                onPress={onResumeDraft}
                haptic={false}
                testID="plan-generator-resume-draft"
              />
            </View>
          ) : null}
          <StepMeta step="goal" />
          <View>
            <Text className="mb-1 text-base font-semibold text-text-primary">{t('Goal')}</Text>
            <Text className="mb-3 text-sm text-text-muted">
              {t('Which goal should this plan train toward?')}
            </Text>
            {goalsLoading ? (
              <Skeleton className="h-16 rounded-xl" />
            ) : goalsMissing ? (
              <LoadError
                message={friendlyError(goalsQuery.failureReason, t('Could not load goals'))}
                onRetry={() => void refetchGoals()}
                testID="plan-generator-goals-retry"
              />
            ) : goals.length === 0 ? (
              <View className="gap-3">
                <Text className="text-sm text-text-muted">
                  {t('Create a goal with a target date, then return here to generate.')}
                </Text>
                {onCreateGoal ? (
                  <Button
                    label={t('Create goal')}
                    onPress={() => {
                      hapticLight();
                      onCreateGoal();
                    }}
                    testID="plan-generator-create-goal"
                  />
                ) : null}
              </View>
            ) : (
              <View className="gap-2">
                {goals.map((g) => {
                  const selected = g.id === selectedGoalId;
                  return (
                    <AnimatedPressable
                      key={g.id}
                      testID={`plan-generator-goal-${g.id}`}
                      onPress={() => {
                        hapticLight();
                        setSelectedGoalIdOverride(g.id);
                      }}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      className={`rounded-xl border px-3 py-3 ${
                        selected ? 'border-brand bg-brand/15' : 'border-border bg-card'
                      }`}
                    >
                      <Text
                        className={`text-sm font-semibold ${
                          selected ? 'text-brand' : 'text-text-primary'
                        }`}
                      >
                        {g.title}
                      </Text>
                      <Text className="mt-0.5 text-xs text-text-muted">
                        {[g.typeLabel, g.targetDateLabel, g.priorityLabel]
                          .filter(Boolean)
                          .join(' · ')}
                      </Text>
                    </AnimatedPressable>
                  );
                })}
                {onCreateGoal ? (
                  <AnimatedPressable
                    hitSlop={8}
                    onPress={() => {
                      hapticLight();
                      onCreateGoal();
                    }}
                    accessibilityRole="button"
                    className="self-start py-1"
                    testID="plan-generator-create-goal"
                  >
                    <Text className="text-sm font-semibold text-brand">
                      {t('Create another goal')}
                    </Text>
                  </AnimatedPressable>
                ) : null}
              </View>
            )}
          </View>
          <Button
            label={t('Continue')}
            onPress={() => {
              hapticLight();
              setFormStep('days');
            }}
            disabled={!selectedGoalId}
            testID="plan-generator-continue-days"
          />
        </>
      ) : null}

      {phase === 'form' && formStep === 'days' ? (
        <>
          <BackLink
            label={t('Goal')}
            testID="plan-generator-back-goal"
            onPress={() => {
              hapticLight();
              setFormStep('goal');
            }}
          />
          <StepMeta step="days" />
          <View>
            <Text className="mb-1 text-base font-semibold text-text-primary">
              {t('Training days')}
            </Text>
            <Text className="mb-3 text-sm text-text-muted">{t('Which days can you train?')}</Text>
            {daysLoading ? (
              <Skeleton className="h-16 rounded-xl" />
            ) : daysMissing ? (
              <LoadError
                message={friendlyError(
                  availabilityQuery.failureReason,
                  t('Could not load your training days'),
                )}
                onRetry={() => void availabilityQuery.refetch()}
                testID="plan-generator-days-retry"
              />
            ) : (
              <View className="flex-row flex-wrap gap-2">
                {DAY_LABELS.map((label, index) => {
                  const selected = days.includes(index);
                  return (
                    <AnimatedPressable
                      key={label}
                      testID={`plan-generator-day-${index}`}
                      onPress={() => toggleDay(index)}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      className={`rounded-xl border px-3 py-1.5 ${
                        selected ? 'border-brand bg-brand/15' : 'border-border bg-card'
                      }`}
                    >
                      <Text
                        className={`text-sm font-medium ${
                          selected ? 'text-brand' : 'text-text-muted'
                        }`}
                      >
                        {label}
                      </Text>
                    </AnimatedPressable>
                  );
                })}
              </View>
            )}
          </View>
          <Button
            label={t('Continue')}
            onPress={() => {
              hapticLight();
              setFormStep('volume');
            }}
            disabled={!availabilityQuery.data || days.length === 0}
            testID="plan-generator-continue-volume"
          />
        </>
      ) : null}

      {phase === 'form' && formStep === 'volume' ? (
        <>
          <BackLink
            label={t('Training days')}
            testID="plan-generator-back-days"
            onPress={() => {
              hapticLight();
              setFormStep('days');
            }}
          />
          <StepMeta step="volume" />
          <View>
            <Text className="mb-1 text-base font-semibold text-text-primary">
              {t('Weekly volume')}
            </Text>
            <Text className="mb-3 text-sm text-text-muted">
              {t('About {hours} hours/week · {band}', { hours: volumeHours, band: volumeBand })}
            </Text>
            <View className="flex-row flex-wrap gap-2">
              {VOLUME_HOUR_CHIPS.map((h) => {
                const selected = volumeHours === h;
                return (
                  <AnimatedPressable
                    key={h}
                    testID={`plan-generator-volume-${h}`}
                    onPress={() => {
                      hapticLight();
                      setVolumeHours(h);
                    }}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    className={`rounded-xl border px-3 py-2 ${
                      selected ? 'border-brand bg-brand/15' : 'border-border bg-card'
                    }`}
                  >
                    <Text
                      className={`text-sm font-semibold ${
                        selected ? 'text-brand' : 'text-text-primary'
                      }`}
                    >
                      {t('{h}h', { h })}
                    </Text>
                  </AnimatedPressable>
                );
              })}
            </View>
          </View>
          <Button
            label={t('Continue')}
            onPress={() => {
              hapticLight();
              setFormStep('sports');
            }}
            testID="plan-generator-continue-sports"
          />
        </>
      ) : null}

      {phase === 'form' && formStep === 'sports' ? (
        <>
          <BackLink
            label={t('Weekly volume')}
            testID="plan-generator-back-volume"
            onPress={() => {
              hapticLight();
              setFormStep('volume');
            }}
          />
          <StepMeta step="sports" />
          <View>
            <Text className="mb-1 text-base font-semibold text-text-primary">{t('Sports')}</Text>
            <Text className="mb-3 text-sm text-text-muted">
              {t('What should this plan train?')}
            </Text>
            <View className="flex-row flex-wrap gap-2">
              {SPORTS.map((s) => {
                const selected = sports.includes(s.id);
                return (
                  <AnimatedPressable
                    key={s.id}
                    testID={`plan-generator-sport-${s.id}`}
                    onPress={() => toggleSport(s.id)}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    className={`rounded-xl border px-3 py-1.5 ${
                      selected ? 'border-brand bg-brand/15' : 'border-border bg-card'
                    }`}
                  >
                    <Text
                      className={`text-sm font-medium ${
                        selected ? 'text-brand' : 'text-text-muted'
                      }`}
                    >
                      {s.label}
                    </Text>
                  </AnimatedPressable>
                );
              })}
            </View>
          </View>
          <Button
            label={t('Continue')}
            onPress={() => {
              hapticLight();
              setFormStep('timeline');
            }}
            disabled={sports.length === 0}
            testID="plan-generator-continue-timeline"
          />
        </>
      ) : null}

      {phase === 'form' && formStep === 'timeline' ? (
        <>
          <BackLink
            label={t('Sports')}
            testID="plan-generator-back-sports"
            onPress={() => {
              hapticLight();
              setFormStep('sports');
            }}
          />
          <StepMeta step="timeline" />
          <View>
            <Text className="mb-1 text-base font-semibold text-text-primary">
              {t('Season timeline')}
            </Text>
            <Text className="mb-3 text-sm text-text-muted">
              {t('When should this plan start and end?')}
            </Text>
            <Text className="mb-2 text-sm font-medium text-text-muted">{t('Start')}</Text>
            <View className="mb-3 flex-row flex-wrap gap-2">
              {(
                [
                  { id: todayYmd, label: t('Today') },
                  { id: mondayYmd, label: t('Next Monday') },
                ] as const
              ).map((opt) => {
                const selected = startYmd === opt.id;
                return (
                  <AnimatedPressable
                    key={opt.label}
                    testID={`plan-start-${opt.id === mondayYmd ? 'monday' : 'today'}`}
                    onPress={() => {
                      hapticLight();
                      setStartYmd(opt.id);
                    }}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    className={`rounded-xl border px-3 py-2 ${
                      selected ? 'border-brand bg-brand/15' : 'border-border bg-card'
                    }`}
                  >
                    <Text
                      className={`text-sm font-semibold ${
                        selected ? 'text-brand' : 'text-text-primary'
                      }`}
                    >
                      {opt.label}
                    </Text>
                  </AnimatedPressable>
                );
              })}
            </View>
            <Text className="mb-1 text-xs text-text-muted">
              {t('Starts {dayChipLabel}', { dayChipLabel: formatDayChipLabel(startYmd) })}
            </Text>

            <Text className="mb-2 mt-3 text-sm font-medium text-text-muted">{t('End')}</Text>
            <View className="mb-2 flex-row flex-wrap gap-2">
              <AnimatedPressable
                testID="plan-end-mode-goal"
                onPress={() => {
                  hapticLight();
                  setPreferDurationEnd(false);
                }}
                disabled={!selectedGoal?.planEndDateKey}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityState={{
                  selected: endMode === 'goal',
                  disabled: !selectedGoal?.planEndDateKey,
                }}
                className={`rounded-xl border px-3 py-2 ${
                  endMode === 'goal' ? 'border-brand bg-brand/15' : 'border-border bg-card'
                } ${!selectedGoal?.planEndDateKey ? 'opacity-40' : ''}`}
              >
                <Text
                  className={`text-sm font-semibold ${
                    endMode === 'goal' ? 'text-brand' : 'text-text-primary'
                  }`}
                >
                  {t('From goal')}
                </Text>
              </AnimatedPressable>
              <AnimatedPressable
                testID="plan-end-mode-duration"
                onPress={() => {
                  hapticLight();
                  setPreferDurationEnd(true);
                }}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityState={{ selected: endMode === 'duration' }}
                className={`rounded-xl border px-3 py-2 ${
                  endMode === 'duration' ? 'border-brand bg-brand/15' : 'border-border bg-card'
                }`}
              >
                <Text
                  className={`text-sm font-semibold ${
                    endMode === 'duration' ? 'text-brand' : 'text-text-primary'
                  }`}
                >
                  {t('Duration')}
                </Text>
              </AnimatedPressable>
            </View>
            {endMode === 'duration' ? (
              <View className="mb-2 flex-row flex-wrap gap-2">
                {DURATION_WEEK_CHIPS.map((w) => {
                  const selected = durationWeeks === w;
                  return (
                    <AnimatedPressable
                      key={w}
                      testID={`plan-duration-${w}`}
                      onPress={() => {
                        hapticLight();
                        setDurationWeeks(clampDurationWeeks(w));
                      }}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      className={`rounded-xl border px-3 py-2 ${
                        selected ? 'border-brand bg-brand/15' : 'border-border bg-card'
                      }`}
                    >
                      <Text
                        className={`text-sm font-semibold ${
                          selected ? 'text-brand' : 'text-text-primary'
                        }`}
                      >
                        {t('{w} wk', { w })}
                      </Text>
                    </AnimatedPressable>
                  );
                })}
              </View>
            ) : null}
            {endYmd && endReady ? (
              <Text className="text-xs text-text-muted">
                {t('Ends {date}', { date: formatDayChipLabel(endYmd) })}
                {selectedGoal ? ` · ${selectedGoal.title}` : ''}
              </Text>
            ) : (
              <Text className="text-xs text-danger">
                {selectedGoal?.planEndDateKey
                  ? t('Season must be at least 4 weeks. Switch to Duration or pick a later goal.')
                  : t('This goal has no target date — choose a duration of at least 4 weeks.')}
              </Text>
            )}
          </View>
          <Button
            label={t('Continue')}
            onPress={() => {
              hapticLight();
              setFormStep('approach');
            }}
            disabled={!endReady}
            testID="plan-generator-continue-approach"
          />
        </>
      ) : null}

      {phase === 'form' && formStep === 'approach' ? (
        <>
          <BackLink
            label={t('Season timeline')}
            testID="plan-generator-back-timeline"
            onPress={() => {
              hapticLight();
              setFormStep('timeline');
            }}
          />
          <StepMeta step="approach" />

          <View>
            <View className="mb-2 flex-row items-center justify-between gap-2">
              <Text className="text-base font-semibold text-text-primary">
                {t('Training approach')}
              </Text>
              <AnimatedPressable
                hitSlop={8}
                onPress={() => {
                  hapticLight();
                  const eventBased = endMode === 'goal' && Boolean(selectedGoal?.planEndDateKey);
                  const weeksToGoal =
                    eventBased && endYmd ? planWeeksThrough(startYmd, endYmd) : null;
                  const pick = recommendStrategy({
                    volumeHours,
                    eventBased,
                    weeksToGoal,
                  });
                  setStrategy(pick.strategy);
                  setStrategyRationale(pick.rationale);
                }}
                accessibilityRole="button"
                accessibilityLabel={t('Help me choose training approach')}
                testID="plan-strategy-help"
              >
                <Text className="text-sm font-semibold text-brand">{t('Help me choose')}</Text>
              </AnimatedPressable>
            </View>
            <View className="flex-row flex-wrap gap-2">
              {PLAN_STRATEGY_OPTIONS.map((opt) => {
                const selected = strategy === opt.id;
                const accent = selected ? theme.brandOnSurface : theme.textMuted;
                return (
                  <AnimatedPressable
                    key={opt.id}
                    testID={`plan-strategy-${opt.id}`}
                    onPress={() => {
                      hapticLight();
                      setStrategy(opt.id);
                      setStrategyRationale(null);
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    accessibilityHint={opt.description}
                    className={`w-[48%] rounded-xl border px-3 py-3 ${
                      selected ? 'border-brand bg-brand/15' : 'border-border bg-card'
                    }`}
                  >
                    <Text
                      className={`mb-1 text-sm font-semibold ${
                        selected ? 'text-brand' : 'text-text-primary'
                      }`}
                    >
                      {opt.label}
                    </Text>
                    <View className="mb-2 opacity-80">
                      <StrategySparkline strategy={opt.id} color={accent} width={112} height={26} />
                    </View>
                    <Text className="text-xs leading-snug text-text-muted">{opt.description}</Text>
                  </AnimatedPressable>
                );
              })}
            </View>
            {strategyRationale ? (
              <View
                className="mt-3 rounded-xl border border-brand/30 bg-brand/10 px-3 py-2"
                testID="plan-strategy-rationale"
              >
                <Text className="text-xs leading-snug text-brand">{strategyRationale}</Text>
              </View>
            ) : null}
          </View>

          <View>
            <Text className="mb-1 text-base font-semibold text-text-primary">
              {t('Recovery cycle')}
            </Text>
            <Text className="mb-3 text-sm text-text-muted">
              {t('How often do you need a rest week?')}
            </Text>
            <View className="gap-2">
              {RECOVERY_RHYTHM_OPTIONS.map((opt) => {
                const selected = recoveryRhythm === opt.id;
                return (
                  <AnimatedPressable
                    key={opt.id}
                    testID={`plan-recovery-${opt.id}`}
                    onPress={() => {
                      hapticLight();
                      setRecoveryRhythm(opt.id);
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    accessibilityHint={opt.description}
                    className={`flex-row items-start gap-3 rounded-xl border px-3 py-3 ${
                      selected ? 'border-brand bg-brand/15' : 'border-border bg-card'
                    }`}
                  >
                    <View className="min-h-11 min-w-11 items-center justify-center rounded-lg border border-border bg-card">
                      <Text
                        className={`text-base font-black ${
                          selected ? 'text-brand' : 'text-text-primary'
                        }`}
                      >
                        {opt.label}
                      </Text>
                    </View>
                    <View className="min-w-0 flex-1">
                      <Text
                        className={`text-sm font-semibold ${
                          selected ? 'text-brand' : 'text-text-primary'
                        }`}
                      >
                        {opt.title}
                      </Text>
                      <Text className="mt-0.5 text-xs leading-snug text-text-muted">
                        {opt.description}
                      </Text>
                    </View>
                  </AnimatedPressable>
                );
              })}
            </View>
          </View>

          <View>
            <Text className="mb-1 text-base font-semibold text-text-primary">
              {t('Starting point')}
            </Text>
            <Text className="mb-3 text-sm text-text-muted">
              {t('How ready are you as the season begins?')}
            </Text>
            <ChipRow
              options={STARTING_PHASE_OPTIONS}
              value={startingPhase}
              onChange={setStartingPhase}
              testIDPrefix="plan-phase"
            />
          </View>

          <View>
            <Text className="mb-2 text-sm font-medium text-text-muted">
              {t('Anything else? (optional)')}
            </Text>
            <TextInput
              className="min-h-[72px] rounded-xl border border-border-control bg-card px-3 py-2 text-text-primary"
              multiline
              value={customInstructions}
              onChangeText={setCustomInstructions}
              placeholder={t('e.g. Keep Tuesdays easy, race in October')}
              accessibilityLabel={t('Anything else? (optional)')}
              placeholderTextColor={theme.textMuted}
              testID="plan-generator-instructions"
            />
          </View>

          <Button
            label={t('Generate plan')}
            onPress={() => void onGenerate()}
            loading={busy}
            disabled={!canGenerate || busy || newerPlan != null}
            testID="plan-generator-generate"
          />
        </>
      ) : null}

      {phase === 'preview' ? (
        <View className="gap-3">
          <Text className="text-base font-semibold text-text-primary">{t('Review your plan')}</Text>
          <Text className="text-sm text-text-muted">
            {t(
              'Check the season phases and first week, then activate. The plan may improve after you connect data.',
            )}
          </Text>

          {phases.length > 0 ? (
            <View className="gap-2">
              <Text className="text-sm font-semibold text-text-primary">{t('Season phases')}</Text>
              {phases.map((p) => {
                const accent = blockTypeColor(theme, p.type);
                return (
                  <View
                    key={p.id}
                    className="rounded-xl border border-border bg-card px-3 py-2.5"
                    testID={`plan-preview-phase-${p.id}`}
                  >
                    <View className="flex-row items-center justify-between gap-2">
                      <View className="min-w-0 flex-1 flex-row items-center gap-2">
                        <View
                          accessibilityLabel={
                            p.type
                              ? t('{type} phase', { type: humanizeBlockType(p.type) })
                              : t('Phase')
                          }
                          style={{ backgroundColor: accent }}
                          className="h-2.5 w-2.5 rounded-sm"
                        />
                        <Text className="flex-1 text-sm font-semibold text-text-primary">
                          {p.title}
                        </Text>
                      </View>
                      <Text className="text-xs text-text-muted">{p.weeksLabel}</Text>
                    </View>
                    {p.rangeLabel ? (
                      <Text className="mt-0.5 text-xs text-text-muted">{p.rangeLabel}</Text>
                    ) : null}
                  </View>
                );
              })}
            </View>
          ) : null}

          <Text className="text-sm font-semibold text-text-primary">{t('First week')}</Text>
          {preview.length === 0 ? (
            <Text className="text-sm text-text-muted">
              {t(
                'No sessions in the preview yet. You can still activate and generate weeks on Plan.',
              )}
            </Text>
          ) : (
            preview.map((w, i) => {
              const dateKey = w.date?.slice?.(0, 10);
              return (
                <View
                  key={w.id ?? `${w.title}-${i}`}
                  testID={`plan-preview-workout-${w.id ?? i}`}
                  className="rounded-xl border border-border bg-card px-3 py-2.5"
                >
                  <View className="flex-row items-center gap-2">
                    <SportIcon type={w.type} size={32} />
                    <Text className="flex-1 text-sm font-semibold text-text-primary">
                      {w.title || t('Workout')}
                    </Text>
                  </View>
                  <Text className="mt-0.5 text-xs text-text-muted">
                    {[
                      humanizeWorkoutType(w.type),
                      dateKey ? formatDayChipLabel(dateKey) : null,
                      w.duration != null ? t('{duration} min', { duration: w.duration }) : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </Text>
                </View>
              );
            })
          )}
          <Button
            label={t('Activate plan')}
            onPress={() => void onActivate()}
            loading={busy}
            disabled={busy}
            testID="plan-generator-activate"
          />
          <Button
            label={t('Back to edit')}
            variant="secondary"
            testID="plan-generator-back-edit"
            onPress={() => {
              hapticLight();
              // Trying again would still be about the plan from before the edit.
              setLastAction(null);
              setOutOfAllowance(false);
              setError(null);
              setPhase('form');
              setFormStep('approach');
            }}
            disabled={busy}
          />
        </View>
      ) : null}
    </View>
  );
}
