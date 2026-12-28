import { useQueryClient } from '@tanstack/react-query';
import type { DailyCheckin } from '@/src/features/log/dailyCheckinApi';
/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md · designed-as-app */
import { useAnnounce } from '@/src/hooks/useAnnounce';
import { router, type Href } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';

import { ApiError, friendlyError } from '@/src/api/errors';
import { QuotaLimitCard } from '@/src/features/subscriptions/QuotaLimitCard';
import { parseQuotaError } from '@/src/features/subscriptions/quota';
import { useAuth } from '@/src/auth/AuthContext';
import { Button } from '@/src/components/Button';
import { DetailSkeleton, Skeleton } from '@/src/components/Skeleton';
import { openInstanceWeb } from '@/src/features/account/openInstanceWeb';
import { isDailyCheckinCompleted } from '@/src/features/log/isDailyCheckinCompleted';
import {
  DAILY_CHECKIN_QUERY_KEY,
  useDailyCheckinQuery,
  useGenerateDailyCheckin,
  useSubmitDailyCheckin,
} from '@/src/features/log/useDailyCheckin';
import { useTodayQuery } from '@/src/features/today/useToday';
import { useAthleteToday } from '@/src/features/profile/useAthleteToday';
import { useKeyboardOverlap } from '@/src/hooks/useKeyboardOverlap';
import { hapticLight, hapticError, hapticSuccess } from '@/src/lib/haptics';
import { useThemeColors } from '@/src/theme/useThemeColors';
import { t } from '@/src/i18n';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const POLL_MS = 2500;
const MAX_POLL_ATTEMPTS = 30; // ~75s

/** Edits of this visit. They belong to one check-in: the next day brings another one. */
type CheckinDraft = {
  checkinId: string | undefined;
  answers: Record<string, 'YES' | 'NO'>;
  notes: string | null;
};

export default function DailyCheckinScreen() {
  const client = useQueryClient();
  const theme = useThemeColors();
  const { instanceUrl } = useAuth();
  const todayQuery = useTodayQuery();
  const {
    data: checkin,
    isLoading,
    isSuccess,
    isError,
    isFetching,
    error,
    refetch,
  } = useDailyCheckinQuery();
  const today = useAthleteToday();
  const generateMutation = useGenerateDailyCheckin();
  const submitMutation = useSubmitDailyCheckin();
  const { containerRef, overlap } = useKeyboardOverlap();
  const insets = useSafeAreaInsets();
  const generateCheckin = generateMutation.mutate;

  const [storedDraft, setStoredDraft] = useState<CheckinDraft | null>(null);
  const checkinId = checkin?.id;
  const draft = useMemo<CheckinDraft>(
    () =>
      storedDraft && storedDraft.checkinId === checkinId
        ? storedDraft
        : { checkinId, answers: {}, notes: null },
    [storedDraft, checkinId],
  );
  const latestDraft = useRef(draft);
  useEffect(() => {
    latestDraft.current = draft;
  }, [draft]);
  /** Work can end after the athlete left. Going back then would close another screen. */
  const isOpen = useRef(true);
  useEffect(() => {
    isOpen.current = true;
    return () => {
      isOpen.current = false;
    };
  }, []);
  const [actionError, setActionError] = useState<string | null>(null);
  useAnnounce(actionError);
  const [timedOut, setTimedOut] = useState(false);
  const pollAttemptsRef = useRef(0);

  const status = checkin?.status;
  const askedToday = generateMutation.variables?.day === today;
  // The server creates the check-in when the questions are ready, some time after it accepted.
  const isWaitingForCheckin = !checkin && askedToday && generateMutation.isSuccess;
  const isGenerating = status === 'PENDING' || status === 'PROCESSING' || isWaitingForCheckin;

  // 1. Auto-trigger generation on mount if no check-in exists for today
  useEffect(() => {
    if (isSuccess && !checkin && !generateMutation.isPending && !askedToday) {
      pollAttemptsRef.current = 0;
      const request = { force: false, day: today };
      generateCheckin(request, {
        onSuccess: () => setTimedOut(false),
        onError: (err) => {
          setActionError(friendlyError(err, t('Failed to generate questions')));
        },
      });
    }
  }, [askedToday, checkin, generateCheckin, generateMutation.isPending, isSuccess, today]);

  // 2. Poll today check-in while generating; cap ~75s then offer Retry / Open web
  useEffect(() => {
    if (!isGenerating) {
      pollAttemptsRef.current = 0;
      return;
    }
    const interval = setInterval(() => {
      pollAttemptsRef.current += 1;
      if (pollAttemptsRef.current >= MAX_POLL_ATTEMPTS) {
        clearInterval(interval);
        setTimedOut(true);
        return;
      }
      void refetch();
    }, POLL_MS);
    return () => clearInterval(interval);
  }, [isGenerating, refetch]);

  // 3. Treat saved answers as the base and keep only this visit's edits in local state.
  const answers = useMemo(() => {
    const saved: Record<string, 'YES' | 'NO'> = {};
    checkin?.questions?.forEach((q) => {
      if (q.answer === 'YES' || q.answer === 'NO') saved[q.id] = q.answer;
    });
    return { ...saved, ...draft.answers };
  }, [draft.answers, checkin?.questions]);
  const userNotes = draft.notes ?? checkin?.userNotes ?? '';

  const onAnswer = (qId: string, value: 'YES' | 'NO') => {
    hapticLight();
    setStoredDraft({ ...draft, answers: { ...draft.answers, [qId]: value } });
  };

  const openWeb = () => void openInstanceWeb(instanceUrl, '/');

  const onSubmit = async () => {
    if (!checkin?.id) return;
    const questionTexts = Object.fromEntries(checkin.questions.map((q) => [q.id, q.text]));
    setActionError(null);
    try {
      await submitMutation.mutateAsync({
        checkinId: checkin.id,
        questionTexts,
        answers,
        // An empty note clears the saved one; only an untouched note is left out.
        userNotes: draft.notes?.trim(),
      });
      void todayQuery.refetch();
      if (!isOpen.current) return;
      hapticSuccess();
      // Answers changed while the others were sent still need a submit.
      if (latestDraft.current === draft) router.back();
    } catch (err) {
      if (!isOpen.current) return;
      hapticError();
      if (err instanceof ApiError && err.status === 409) {
        const data = (err.body as { data?: Pick<DailyCheckin, 'questions' | 'status'> } | null)
          ?.data;
        if (data && Array.isArray(data.questions)) {
          const kept: CheckinDraft['answers'] = {};
          for (const q of data.questions) {
            const value = latestDraft.current.answers[q.id] ?? answers[q.id];
            if (value && questionTexts[q.id] === q.text) kept[q.id] = value;
          }
          if (latestDraft.current.checkinId !== checkin.id) return;
          setStoredDraft({ ...latestDraft.current, answers: kept });
          client.setQueriesData<DailyCheckin | null>(
            { queryKey: DAILY_CHECKIN_QUERY_KEY },
            (old) =>
              old?.id === checkin.id
                ? { ...old, questions: data.questions, status: data.status ?? old.status }
                : old,
          );
        } else void refetch();
        setActionError(t('The questions changed. Review your answers and submit again.'));
        return;
      }
      setActionError(friendlyError(err, t('Failed to submit check-in')));
    }
  };

  /** New questions replace the saved answers, so ask for them only when there are none. */
  const handleRetry = async () => {
    setActionError(null);
    const latest = await refetch();
    if (!isOpen.current || latest.isError) return;
    // The questions were never asked for after a failed read; the effect above does that.
    if (isError && !generateMutation.isError && !timedOut) return;
    setTimedOut(false);
    pollAttemptsRef.current = 0;
    const isReady = latest.data?.status !== 'PENDING' && latest.data?.status !== 'PROCESSING';
    if (isReady && latest.data?.questions?.length) {
      generateMutation.reset();
      return;
    }
    generateMutation.mutate({ force: true, day: today });
  };

  const allAnswered =
    checkin?.questions &&
    checkin.questions.length > 0 &&
    checkin.questions.every((q) => answers[q.id] != null);

  const renderContent = () => {
    if (isLoading || (generateMutation.isPending && !checkin)) {
      return <DetailSkeleton />;
    }

    if (timedOut && isGenerating) {
      return (
        <View className="content-column flex-1 items-center justify-center bg-surface p-6">
          <Text accessibilityRole="header" className="text-lg font-semibold text-text-primary">
            {t('Still preparing…')}
          </Text>
          <Text className="mt-2 text-center text-sm text-danger">
            {t('Check-in generation timed out. Retry or continue in Coach Watts.')}
          </Text>
          <View className="mt-6 w-full gap-3">
            <Button
              label={t('Try Again')}
              loading={isFetching}
              onPress={() => void handleRetry()}
            />
            <Button label={t('Open Coach Watts')} variant="secondary" onPress={openWeb} />
            <Button label={t('Go Back')} variant="secondary" onPress={() => router.back()} />
          </View>
        </View>
      );
    }

    if (generateMutation.isError || isError) {
      const displayErr = generateMutation.error || error;
      const quota = parseQuotaError(displayErr, 'DAILY_CHECKIN');
      if (quota) {
        return (
          <View className="content-column flex-1 justify-center bg-surface p-6">
            <QuotaLimitCard
              info={quota}
              surface="daily_checkin"
              onDismiss={() => {
                generateMutation.reset();
                setActionError(null);
                router.back();
              }}
            />
          </View>
        );
      }
      return (
        <View className="content-column flex-1 items-center justify-center bg-surface p-6">
          <Text accessibilityRole="header" className="text-lg font-semibold text-text-primary">
            {t('Could not prepare check-in')}
          </Text>
          <Text className="mt-2 text-center text-sm text-danger">
            {friendlyError(displayErr, t('An error occurred during generation.'))}
          </Text>
          <View className="mt-6 w-full gap-3">
            <Button
              label={t('Try Again')}
              loading={isFetching}
              onPress={() => void handleRetry()}
            />
            <Button label={t('Open Coach Watts')} variant="secondary" onPress={openWeb} />
            <Button label={t('Go Back')} variant="secondary" onPress={() => router.back()} />
          </View>
        </View>
      );
    }

    if (isGenerating) {
      return (
        <View className="flex-1 bg-surface pt-2" testID="daily-checkin-generating">
          <Text className="mb-1 text-base font-semibold text-text-primary">
            {t('Preparing your questions…')}
          </Text>
          <Text className="mb-6 text-xs text-text-muted">
            {t("Coach is analyzing your recent training to tailor today's check-in.")}
          </Text>
          <View className="gap-4">
            <Skeleton className="h-16 w-full rounded-xl" />
            <Skeleton className="h-16 w-full rounded-xl" />
            <Skeleton className="h-16 w-full rounded-xl" />
            <Skeleton className="mt-2 h-12 w-full rounded-xl" />
          </View>
        </View>
      );
    }

    if (!checkin?.questions || checkin.questions.length === 0) {
      return (
        <View className="content-column flex-1 items-center justify-center bg-surface p-6">
          <Text className="text-base font-semibold text-text-primary">
            {t('Nothing to check in today')}
          </Text>
          <Text className="mt-2 text-center text-sm text-text-muted">
            {t('Coach will ask when it matters.')}
          </Text>
          <View className="mt-6 w-full gap-3">
            <Button
              label={t('Log wellness instead')}
              onPress={() => router.replace('/(app)/(tabs)/log?section=wellness' as Href)}
            />
            <Button
              label={t('Generate questions')}
              variant="secondary"
              loading={generateMutation.isPending || isFetching}
              onPress={() => void handleRetry()}
            />
            <Button label={t('Go Back')} variant="secondary" onPress={() => router.back()} />
          </View>
        </View>
      );
    }

    return (
      <ScrollView
        className="flex-1 bg-surface"
        contentContainerStyle={{ paddingBottom: 24 }}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
      >
        {isDailyCheckinCompleted(checkin) ? (
          <Text className="mb-2 text-xs text-brand">
            {t('Already completed — you can edit answers.')}
          </Text>
        ) : null}

        <View className="mt-2 gap-4">
          {checkin.questions.map((q) => {
            const currentAnswer = answers[q.id];
            return (
              <View key={q.id} className="rounded-xl border border-border bg-card p-4">
                <Text className="text-base leading-6 text-text-body">{q.text}</Text>
                <View className="mt-4 flex-row gap-3">
                  <Pressable
                    testID={`daily-checkin-${q.id}-yes`}
                    accessibilityRole="radio"
                    accessibilityLabel={t('Yes: {text}', { text: q.text })}
                    accessibilityState={{ checked: currentAnswer === 'YES' }}
                    onPress={() => onAnswer(q.id, 'YES')}
                    className={`flex-1 items-center justify-center rounded-lg border py-2.5 ${
                      currentAnswer === 'YES' ? 'border-brand bg-brand/10' : 'border-border bg-card'
                    }`}
                  >
                    <Text
                      className={`text-sm font-semibold ${
                        currentAnswer === 'YES' ? 'text-brand' : 'text-text-muted'
                      }`}
                    >
                      {t('YES')}
                    </Text>
                  </Pressable>
                  <Pressable
                    testID={`daily-checkin-${q.id}-no`}
                    accessibilityRole="radio"
                    accessibilityLabel={`No: ${q.text}`}
                    accessibilityState={{ checked: currentAnswer === 'NO' }}
                    onPress={() => onAnswer(q.id, 'NO')}
                    className={`flex-1 items-center justify-center rounded-lg border py-2.5 ${
                      currentAnswer === 'NO'
                        ? 'border-danger bg-danger/10'
                        : 'border-border bg-card'
                    }`}
                  >
                    <Text
                      className={`text-sm font-semibold ${
                        currentAnswer === 'NO' ? 'text-danger' : 'text-text-muted'
                      }`}
                    >
                      {t('NO')}
                    </Text>
                  </Pressable>
                </View>
              </View>
            );
          })}
        </View>

        <View className="mt-6">
          <Text className="mb-2 text-xs uppercase tracking-wide text-text-muted">
            {t('Notes for Coach (Optional)')}
          </Text>
          <TextInput
            accessibilityLabel={t('Notes for Coach (Optional)')}
            testID="daily-checkin-notes"
            className="min-h-[80px] w-full rounded-lg border border-border bg-card px-3 py-2 text-base text-text-primary"
            placeholder={t('Add context about how you feel, soreness, stress...')}
            placeholderTextColor={theme.textMuted}
            multiline
            numberOfLines={3}
            textAlignVertical="top"
            value={userNotes}
            onChangeText={(notes) => setStoredDraft({ ...draft, notes })}
          />
        </View>

        {actionError ? (
          <Text accessibilityLiveRegion="polite" className="mt-4 text-sm text-danger">
            {actionError}
          </Text>
        ) : null}
      </ScrollView>
    );
  };

  const hasQuestions = Boolean(checkin?.questions?.length) && !isGenerating;

  return (
    <View className="flex-1 justify-end">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('Dismiss daily check-in')}
        className="absolute inset-0 bg-black/60"
        onPress={() => {
          Keyboard.dismiss();
          router.back();
        }}
      />
      <View
        ref={containerRef}
        testID="daily-checkin-sheet"
        accessibilityViewIsModal={Platform.OS === 'ios'}
        accessibilityRole="summary"
        accessibilityLabel={t('Daily Coach Check-In')}
        className="h-[88%] rounded-t-3xl bg-surface pt-4"
        style={{
          paddingBottom: 40 + overlap,
          paddingLeft: 24 + insets.left,
          paddingRight: 24 + insets.right,
        }}
      >
        <View className="content-column min-h-0 flex-1">
          <View className="mb-4 h-1 w-10 self-center rounded-full bg-border-strong" />

          <View className="mb-4 flex-row items-start justify-between">
            <View className="min-w-0 flex-1 pr-3">
              <Text accessibilityRole="header" className="text-xl font-bold text-text-primary">
                {t('Daily Coach Check-In')}
              </Text>
              <Text className="mt-0.5 text-xs leading-4 text-text-muted">
                {t("Answer a few quick questions to tailor today's training.")}
              </Text>
            </View>
            <Pressable
              testID="daily-checkin-cancel"
              accessibilityRole="button"
              accessibilityLabel={t('Cancel daily check-in')}
              hitSlop={8}
              className="p-1 active:opacity-70"
              onPress={() => router.back()}
            >
              <Text className="text-base font-semibold text-text-muted">{t('Cancel')}</Text>
            </Pressable>
          </View>

          <View className="min-h-0 flex-1">{renderContent()}</View>

          {hasQuestions ? (
            <View className="border-t border-border bg-surface pt-3">
              <Button
                testID="daily-checkin-submit"
                label={t('Submit Check-In')}
                disabled={!allAnswered}
                loading={submitMutation.isPending}
                onPress={onSubmit}
              />
            </View>
          ) : null}
        </View>
      </View>
    </View>
  );
}
