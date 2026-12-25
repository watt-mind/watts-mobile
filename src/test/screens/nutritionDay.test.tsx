import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  fetchTodayNutrition: vi.fn(),
  quickAddHydration: vi.fn(async () => ({})),
  patchNutritionNotes: vi.fn(async () => {}),
}));
const Nothing = vi.hoisted(() => () => null);

vi.mock('expo-router', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/src/auth/AuthContext', () => ({ useAuth: () => ({ instanceUrl: '' }) }));
vi.mock('@/src/features/account/openInstanceWeb', () => ({ openInstanceWeb: vi.fn() }));
vi.mock('@/src/features/profile/useProfile', () => ({
  useAthleteProfileQuery: () => ({ data: undefined }),
}));
vi.mock('@/src/components/ActionSheet', () => ({ showActionSheet: vi.fn() }));
vi.mock('@/src/components/Spinner', () => ({ Spinner: Nothing }));
vi.mock('@/src/features/nutrition/api', () => api);
vi.mock('@/src/features/nutrition/nutritionSettingsApi', () => ({
  fetchNutritionSettings: async () => ({}),
}));
vi.mock('@/src/features/nutrition/EditNutritionItemSheet', () => ({
  EditNutritionItemSheet: Nothing,
}));
vi.mock('@/src/features/nutrition/NutritionMacroExplainSheet', () => ({
  NutritionMacroExplainSheet: Nothing,
}));

import { emptyNutritionDay } from '@/src/features/nutrition/mapNutrition';
import { NutritionSection } from '@/src/features/nutrition/NutritionSection';

const show = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <NutritionSection />
    </QueryClientProvider>,
  );

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 24, 23, 59));
  api.fetchTodayNutrition.mockImplementation(async (date: string) => emptyNutritionDay(date));
});
afterEach(() => vi.useRealTimers());

it('adds water to the new day once midnight has passed', async () => {
  show();
  await act(() => vi.advanceTimersByTimeAsync(2 * 60_000));
  expect(screen.getByText('Today')).toBeTruthy();
  fireEvent.click(screen.getByLabelText(/^Add 250.* hydration$/));
  await act(() => vi.advanceTimersByTimeAsync(0));
  expect(api.quickAddHydration).toHaveBeenCalledWith({ date: '2026-12-25', volumeMl: 250 });
});

it('keeps an earlier day that was picked', async () => {
  show();
  fireEvent.click(screen.getByLabelText('Previous day'));
  await act(() => vi.advanceTimersByTimeAsync(2 * 60_000));
  expect(screen.getAllByText('2026-12-23').length).toBeGreaterThan(0);
});

it('takes day notes once the saved ones have arrived, and keeps what is typed', async () => {
  let notes = 'Breakfast';
  api.fetchTodayNutrition.mockImplementation(
    async (date: string) =>
      new Promise((resolve) =>
        setTimeout(() => resolve({ ...emptyNutritionDay(date), id: 'n1', notes }), 1000),
      ),
  );
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <NutritionSection />
    </QueryClientProvider>,
  );
  const input = screen.getByTestId<HTMLInputElement>('nutrition-day-notes-input');
  expect(input.readOnly).toBe(true);
  await act(() => vi.advanceTimersByTimeAsync(1100));
  expect(input.readOnly).toBe(false);
  expect(input.value).toBe('Breakfast');

  fireEvent.change(input, { target: { value: 'Breakfast, still hungry' } });
  notes = 'Changed on the web';
  await act(async () => {
    void client.invalidateQueries();
    await vi.advanceTimersByTimeAsync(1100);
  });
  expect(screen.getByDisplayValue('Breakfast, still hungry')).toBeTruthy();
});

it('adds water to the new day in the first seconds after midnight', async () => {
  vi.setSystemTime(new Date(2026, 11, 24, 23, 59, 50));
  show();
  await act(() => vi.advanceTimersByTimeAsync(14_000));
  fireEvent.click(screen.getByLabelText(/^Add 250.* hydration$/));
  await act(() => vi.advanceTimersByTimeAsync(0));
  expect(api.quickAddHydration).toHaveBeenLastCalledWith({ date: '2026-12-25', volumeMl: 250 });
});

it('keeps unsaved notes with their day when the next one starts', async () => {
  show();
  await act(() => vi.advanceTimersByTimeAsync(0));
  fireEvent.change(screen.getByTestId('nutrition-day-notes-input'), {
    target: { value: 'Hungry' },
  });
  await act(() => vi.advanceTimersByTimeAsync(2 * 60_000));
  expect(screen.queryByDisplayValue('Hungry')).toBeNull();
  fireEvent.click(screen.getByLabelText('Previous day'));
  await act(() => vi.advanceTimersByTimeAsync(0));
  expect(screen.getByDisplayValue('Hungry')).toBeTruthy();
});

it('confirms saved notes only while they are what the editor shows', async () => {
  show();
  await act(() => vi.advanceTimersByTimeAsync(0));
  const type = (value: string) =>
    fireEvent.change(screen.getByTestId('nutrition-day-notes-input'), { target: { value } });
  let finish!: () => void;
  api.patchNutritionNotes.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
  type('Hungry');
  fireEvent.click(screen.getByText('Save notes'));
  await act(() => vi.advanceTimersByTimeAsync(0));
  type('Hungry after lunch');
  await act(async () => finish());
  await act(() => vi.advanceTimersByTimeAsync(100));
  expect(screen.queryByText('Notes saved.')).toBeNull();
  expect(screen.getByDisplayValue('Hungry after lunch')).toBeTruthy();

  fireEvent.click(screen.getByText('Save notes'));
  await act(() => vi.advanceTimersByTimeAsync(100));
  expect(screen.getByText('Notes saved.')).toBeTruthy();
});
