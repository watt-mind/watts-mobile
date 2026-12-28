import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  fetchNutritionPlan: vi.fn(),
  regenerateDayFuelingPlan: vi.fn(),
  fetchNutritionGrocery: vi.fn(),
  generateNutritionPlanDraft: vi.fn(async () => ({})),
  requestMealRecommendationOptions: vi.fn(),
  patchNutritionPlanMeal: vi.fn(async () => ({})),
}));

vi.mock('expo-router', () => ({
  router: { push: vi.fn(), replace: vi.fn() },
  Stack: { Screen: () => null },
  useLocalSearchParams: () => ({ start: '2026-12-21', end: '2026-12-27' }),
}));
vi.mock('@/src/features/nutrition/api', () => api);
vi.mock('@/src/features/nutrition/PlanNutritionStrategySegment', () => ({
  PlanNutritionStrategySegment: () => null,
}));
vi.mock('@/src/features/subscriptions/QuotaLimitCard', () => ({ QuotaLimitCard: () => null }));
vi.mock('@/src/features/profile/mapProfile', () => ({ isNutritionTrackingEnabled: () => true }));
vi.mock('@/src/features/profile/useProfile', () => ({
  useAthleteProfileQuery: () => ({ data: {}, isLoading: false }),
}));
vi.mock('@/src/components/Skeleton', () => ({ Skeleton: () => null, ListSkeleton: () => null }));
vi.mock('@/src/components/Spinner', () => ({ Spinner: () => null }));
vi.mock('@/src/components/BottomSheet', () => ({
  BottomSheet: ({ visible, children }: { visible: boolean; children: React.ReactNode }) =>
    visible ? children : null,
}));

import PlanGroceryScreen from '@/app/(app)/plan/grocery';
import { PlanNutritionSegment } from '@/src/features/plans/PlanNutritionSegment';
import { activateLocale } from '@/src/i18n';

const WARNING = 'Names a food you now exclude';

function show(screenToShow: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}>{screenToShow}</QueryClientProvider>);
}
async function showWeek() {
  show(<PlanNutritionSegment />);
  fireEvent.click(screen.getByTestId('plan-nutrition-submode-plan'));
  await act(() => vi.advanceTimersByTimeAsync(10));
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 27, 23, 59));
});
afterEach(() => {
  vi.useRealTimers();
  activateLocale('en', 'en-US');
});

it('warns about meals and options with a food that is now excluded', async () => {
  api.fetchNutritionPlan.mockResolvedValue({
    id: 'np1',
    meals: [
      {
        id: 'm1',
        date: '2026-12-22',
        windowType: 'DAILY_BASE:lunch',
        mealJson: { title: 'Rice noodles', namesExcludedFood: true },
      },
    ],
  });
  api.requestMealRecommendationOptions.mockResolvedValue([
    { title: 'Satay', namesExcludedFood: true },
    { title: 'Pasta' },
  ]);
  await showWeek();
  expect(screen.getAllByText(WARNING)).toHaveLength(1);
  fireEvent.click(screen.getByLabelText(/Dec 22/));
  expect(screen.getByText('Rice noodles')).toBeTruthy();
  expect(screen.getAllByText(WARNING)).toHaveLength(2);
  fireEvent.click(screen.getByText('Replace'));
  await act(() => vi.advanceTimersByTimeAsync(10));
  expect(screen.getByTestId('plan-nutrition-meal-option-0').textContent).toContain(WARNING);
  expect(screen.getByTestId('plan-nutrition-meal-option-1').textContent).not.toContain(WARNING);
});

it('takes no choice while new options are on their way', async () => {
  const mealJson = { title: 'Rice noodles' };
  api.fetchNutritionPlan.mockResolvedValue({
    id: 'np1',
    meals: [{ id: 'm1', date: '2026-12-22', windowType: 'DAILY_BASE:lunch', mealJson }],
  });
  api.requestMealRecommendationOptions.mockResolvedValueOnce([{ title: 'Pasta' }]);
  await showWeek();
  fireEvent.click(screen.getByLabelText(/Dec 22/));
  fireEvent.click(screen.getByText('Replace'));
  await act(() => vi.advanceTimersByTimeAsync(10));
  let finish!: (options: object[]) => void;
  api.requestMealRecommendationOptions.mockReturnValueOnce(
    new Promise((resolve) => (finish = resolve)),
  );
  fireEvent.click(screen.getByText('✨ Suggest AI meal'));
  await act(() => vi.advanceTimersByTimeAsync(10));
  fireEvent.click(screen.getByTestId('plan-nutrition-meal-option-0'));
  await act(async () => finish([{ title: 'Fish' }]));
  await act(() => vi.advanceTimersByTimeAsync(10));
  expect(screen.getByText('Fish')).toBeTruthy();
  fireEvent.click(screen.getByTestId('plan-nutrition-meal-lock'));
  await act(() => vi.advanceTimersByTimeAsync(10));
  expect(api.patchNutritionPlanMeal).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Fish'));
  fireEvent.click(screen.getByTestId('plan-nutrition-meal-lock'));
  await act(() => vi.advanceTimersByTimeAsync(10));
  expect(api.patchNutritionPlanMeal).toHaveBeenCalledOnce();
});

it('shows a failed request as an error that can be retried, not as an empty week', async () => {
  api.fetchNutritionPlan.mockRejectedValueOnce(new Error('No answer'));
  await showWeek();
  expect(screen.queryByTestId('plan-nutrition-empty')).toBeNull();
  api.fetchNutritionPlan.mockResolvedValueOnce(null);
  fireEvent.click(screen.getByText('Retry'));
  await act(() => vi.advanceTimersByTimeAsync(10));
  expect(screen.getByTestId('plan-nutrition-empty')).toBeTruthy();
});

it('moves on to the new week on Monday', async () => {
  api.fetchNutritionPlan.mockResolvedValue(null);
  await showWeek();
  await act(() => vi.advanceTimersByTimeAsync(2 * 60_000));
  fireEvent.click(screen.getByText('Generate draft'));
  await act(() => vi.advanceTimersByTimeAsync(10));
  expect(api.generateNutritionPlanDraft).toHaveBeenCalledWith('2026-12-28', '2027-01-03');
});

it('writes grocery quantities as numbers of the language', async () => {
  activateLocale('de', 'de-DE');
  api.fetchNutritionGrocery.mockResolvedValue({
    items: [
      { ingredient: 'Reis', quantity: 0.1 + 0.2, writtenQuantities: ['eine Handvoll'], unit: 'kg' },
    ],
  });
  show(<PlanGroceryScreen />);
  await act(() => vi.advanceTimersByTimeAsync(10));
  expect(screen.getByText('0,3 + eine Handvoll · kg')).toBeTruthy();
});

it('says that a draft without meals exists', async () => {
  api.fetchNutritionPlan.mockResolvedValue({ id: 'np1', meals: [] });
  await showWeek();
  expect(
    screen.getByText('There is a draft for this week, but no matching meals were found for it.'),
  ).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Regenerate draft' })).toBeTruthy();
});

it('explains why a locked day did not change', async () => {
  api.fetchNutritionPlan.mockResolvedValue({
    id: 'np1',
    meals: [
      { id: 'm1', date: '2026-12-22', windowType: 'DAILY_BASE:lunch', mealJson: { title: 'Rice' } },
    ],
  });
  api.regenerateDayFuelingPlan.mockResolvedValue({ skipped: true });
  await showWeek();
  fireEvent.click(screen.getByLabelText(/Dec 22/));
  fireEvent.click(screen.getByText('Regenerate day fueling'));
  await act(() => vi.advanceTimersByTimeAsync(50));
  expect(screen.getByText(/existing fueling plan was kept/)).toBeTruthy();
});
