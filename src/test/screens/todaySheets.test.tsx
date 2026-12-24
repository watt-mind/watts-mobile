import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '@/src/api/errors';

const SERVER_ERROR = 'Server error (503) — try again shortly';

const api = vi.hoisted(() => ({
  fetchTodayView: vi.fn(),
  generateTodayRecommendation: vi.fn(),
  fetchRecommendationStatus: vi.fn(),
  generateAdHocWorkout: vi.fn(),
  fetchAdHocGenerateStatus: vi.fn(),
}));
const idleQuery = vi.hoisted(() => () => ({ data: undefined, refetch: vi.fn() }));
const Nothing = vi.hoisted(() => () => null);

vi.mock('react-native', async (original) => ({
  ...(await original<typeof import('react-native')>()),
  // The one of the web stays until its closing animation ends, which never happens here.
  Modal: ({ visible, children }: { visible: boolean; children: ReactNode }) =>
    visible ? children : null,
}));
vi.mock('expo-router', () => ({ router: { push: vi.fn() } }));
vi.mock('react-native-reanimated', async () => {
  const { View } = await import('react-native');
  const entering = { duration: () => ({ delay: () => undefined }) };
  return {
    default: { View: ({ children }: { children: ReactNode }) => <View>{children}</View> },
    FadeInDown: entering,
  };
});
vi.mock('@/src/auth/AuthContext', () => ({
  useAuth: () => ({ instanceUrl: 'https://coachwatts.com', user: null }),
}));
vi.mock('@/src/features/today/api', () => ({ ...api, acceptRecommendation: vi.fn() }));
vi.mock('@/src/features/today/adHocApi', () => api);
vi.mock('@/src/features/today/syncTodayWidget', () => ({ syncTodayWidget: vi.fn() }));
vi.mock('@/src/features/activity/useActivity', () => ({
  ACTIVITY_GLANCE_WORKOUTS_KEY: ['glance'],
  UPCOMING_PLANNED_QUERY_KEY: ['upcoming'],
  useCompletePlannedWorkout: () => ({}),
  useSkipPlannedWorkout: () => ({}),
  useRecentActivityQuery: idleQuery,
  useUpcomingPlannedQuery: idleQuery,
}));
vi.mock('@/src/features/nutrition/useNutrition', () => ({ useTodayNutritionQuery: idleQuery }));
vi.mock('@/src/features/account/openInstanceWeb', () => ({ openInstanceWeb: vi.fn() }));
vi.mock('@/src/features/activation/useActivationStatus', () => ({
  useActivationStatus: idleQuery,
}));
vi.mock('@/src/features/health/useHealthSyncPreferences', () => ({
  useHealthSyncPreferences: () => ({ preferences: { syncEnabled: true } }),
}));
vi.mock('@/src/features/integrations/useIntegrationStatus', () => ({
  useIntegrationStatus: () => ({ isSuccess: true, connectedCount: 1 }),
}));
vi.mock('@/src/features/log/useDailyCheckin', () => ({ useDailyCheckinQuery: idleQuery }));
vi.mock('@/src/features/profile/useProfile', () => ({ useAthleteProfileQuery: idleQuery }));
vi.mock('@/src/features/profile/useRecentWellness', () => ({ DASHBOARD_PROFILE_KEY: ['d'] }));
vi.mock('@/src/features/recovery/useRecovery', () => ({ useActiveRecoveryQuery: idleQuery }));
vi.mock('@/src/features/performance/usePmc', () => ({ pmcQueryKey: () => ['pmc'] }));
vi.mock('@/src/features/stats/useMonthlyProgress', () => ({
  monthlyComparisonQueryKey: () => ['monthly'],
}));
vi.mock('@/src/features/subscriptions/useQuotaAllowances', () => ({
  useRefreshQuotaAllowances: () => vi.fn(),
}));
vi.mock('@/src/hooks/useTabScrollPadding', () => ({ useTabScrollPadding: () => 0 }));
vi.mock('@/src/components/Skeleton', () => ({ Skeleton: Nothing, SkeletonScreen: Nothing }));
vi.mock('@/src/components/SportIcon', () => ({ SportIcon: Nothing }));
vi.mock('@/src/components/Spinner', () => ({ Spinner: Nothing }));
vi.mock('@/src/features/activation/FinishSetupCard', () => ({ FinishSetupCard: Nothing }));
vi.mock('@/src/features/nutrition/FuelStateDecisionLink', () => ({
  FuelStateDecisionLink: Nothing,
}));
vi.mock('@/src/features/nutrition/NutritionGlance', () => ({ NutritionGlance: Nothing }));
vi.mock('@/src/features/today/analysis-ready-card', () => ({ AnalysisReadyCard: Nothing }));
vi.mock('@/src/features/subscriptions/AllowanceHint', () => ({ AllowanceHint: Nothing }));
vi.mock('@/src/features/subscriptions/QuotaLimitCard', () => ({ QuotaLimitCard: Nothing }));
vi.mock('@/src/features/today/coming-up-strip', () => ({ ComingUpStrip: Nothing }));
vi.mock('@/src/features/today/UpcomingEventsGlance', () => ({ UpcomingEventsGlance: Nothing }));
vi.mock('@/src/features/performance/TrainingLoadGlance', () => ({ TrainingLoadGlance: Nothing }));
vi.mock('@/src/features/stats/MonthlyProgressGlance', () => ({ MonthlyProgressGlance: Nothing }));
vi.mock('@/src/features/today/wellness-section', () => ({ WellnessSection: Nothing }));
vi.mock('@/src/features/today/recently-teaser', () => ({ RecentlyTeaser: Nothing }));
vi.mock('@/src/features/today/week-glance-strip', () => ({ WeekGlanceStrip: Nothing }));
vi.mock('@/src/features/today/RecommendationDetailSheet', () => ({
  RecommendationDetailSheet: Nothing,
}));

import TodayScreen from '@/app/(app)/(tabs)/today/index';

const recommendation = {
  recommendationId: 'r1',
  action: 'proceed',
  reasoning: 'Fresh legs.',
  canAccept: true,
  userAccepted: false,
  confidence: null,
  plannedWorkout: null,
  raw: null,
};

/** A request that the test answers itself. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

async function openSheet(button: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <TodayScreen />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByText(button));
}

const press = (label: string) => fireEvent.click(screen.getAllByText(label).at(-1)!);

beforeEach(() => {
  api.fetchTodayView.mockResolvedValue(recommendation);
});

describe('refining the recommendation', () => {
  const field = () => screen.queryByPlaceholderText<HTMLTextAreaElement>(/feeling extra tired/);

  async function submitText() {
    await openSheet('Refine');
    fireEvent.change(field()!, { target: { value: 'Sore calves' } });
    press('Refine Plan');
  }

  it('keeps the sheet, the text and one request while it waits, then closes', async () => {
    const request = deferred<{ jobId?: string }>();
    api.generateTodayRecommendation.mockReturnValue(request.promise);
    await submitText();
    press('Refine Plan');
    await waitFor(() => expect(api.generateTodayRecommendation).toHaveBeenCalledOnce());
    expect(api.generateTodayRecommendation).toHaveBeenCalledWith('Sore calves');
    expect(field()?.value).toBe('Sore calves');

    await act(async () => request.resolve({}));
    await waitFor(() => expect(field()).toBeNull());
    press('Refine');
    expect(field()?.value).toBe('');
  });

  it('shows a failure in the sheet and sends the same text again', async () => {
    api.generateTodayRecommendation.mockRejectedValue(new ApiError('', 503));
    await submitText();
    await screen.findAllByText(SERVER_ERROR);
    expect(field()?.value).toBe('Sore calves');

    press('Refine Plan');
    await waitFor(() => expect(api.generateTodayRecommendation).toHaveBeenCalledTimes(2));
    expect(api.generateTodayRecommendation).toHaveBeenLastCalledWith('Sore calves');
  });

  it('shows a reached plan limit in the sheet', async () => {
    api.generateTodayRecommendation.mockRejectedValue(new ApiError('Quota exceeded', 429));
    await submitText();
    await screen.findByText('Daily recommendation limit reached');
    expect(field()?.value).toBe('Sore calves');
  });

  it('restores the text when the request fails after the sheet was closed', async () => {
    const request = deferred<{ jobId?: string }>();
    api.generateTodayRecommendation.mockReturnValue(request.promise);
    await submitText();
    press('Close');
    await waitFor(() => expect(field()).toBeNull());

    await act(async () => request.reject(new ApiError('', 503)));
    await screen.findByText(SERVER_ERROR);
    press('Refine');
    expect(field()?.value).toBe('Sore calves');
    expect(screen.queryByText(SERVER_ERROR)).toBeNull();
  });

  it('empties once the analysis is done, and checks one at a time', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const check = deferred<{ isRunning: boolean }>();
      api.fetchRecommendationStatus.mockReturnValue(check.promise);
      api.generateTodayRecommendation.mockResolvedValue({ jobId: 'j1' });
      await submitText();
      await waitFor(() => expect(field()).toBeNull());
      await act(() => vi.advanceTimersByTimeAsync(8000));
      expect(api.fetchRecommendationStatus).toHaveBeenCalledOnce();

      await act(async () => check.resolve({ isRunning: false }));
      press('Refine');
      expect(field()?.value).toBe('');
    } finally {
      vi.useRealTimers();
    }
  });

  it('drops the text on Cancel', async () => {
    await openSheet('Refine');
    fireEvent.change(field()!, { target: { value: 'Sore calves' } });
    press('Cancel');
    await waitFor(() => expect(field()).toBeNull());
    press('Refine');
    expect(field()?.value).toBe('');
  });
});

describe('generating an ad-hoc workout', () => {
  const notes = () => screen.queryByPlaceholderText<HTMLTextAreaElement>(/high cadence/);

  async function submitNotes() {
    api.fetchTodayView.mockResolvedValue({
      ...recommendation,
      recommendationId: null,
      plannedWorkout: { id: 'p1', title: 'Easy spin', type: 'Ride' },
    });
    await openSheet('Generate Ad-Hoc Workout');
    fireEvent.change(notes()!, { target: { value: 'Hill repeats' } });
    press('Generate Workout');
  }

  it('sends one request and closes once the server accepts it', async () => {
    const request = deferred<{ success: boolean; jobId: string }>();
    api.generateAdHocWorkout.mockReturnValue(request.promise);
    await submitNotes();
    press('Generate Workout');
    await waitFor(() => expect(api.generateAdHocWorkout).toHaveBeenCalledOnce());
    expect(notes()?.value).toBe('Hill repeats');

    await act(async () => request.resolve({ success: true, jobId: 'j1' }));
    await waitFor(() => expect(notes()).toBeNull());
  });

  it('keeps the form and shows the failure in the sheet', async () => {
    api.generateAdHocWorkout.mockRejectedValue(new ApiError('', 503));
    await submitNotes();
    // Once on the screen behind, once in the sheet.
    await waitFor(() => expect(screen.getAllByText(SERVER_ERROR)).toHaveLength(2));
    expect(notes()?.value).toBe('Hill repeats');
  });
});
