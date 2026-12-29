import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  timezone: undefined as string | undefined,
  fetchTodayNutrition: vi.fn(),
  quickAddHydration: vi.fn(async () => ({})),
  logNutritionItem: vi.fn(async (_payload: { items: { logged_at: string }[] }) => {}),
  patchNutritionNotes: vi.fn(async () => {}),
}));
const fetchSettings = vi.hoisted(() => vi.fn());
const Nothing = vi.hoisted(() => () => null);

vi.mock('expo-router', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/src/auth/AuthContext', () => ({ useAuth: () => ({ instanceUrl: '' }) }));
vi.mock('@/src/features/account/openInstanceWeb', () => ({ openInstanceWeb: vi.fn() }));
vi.mock('@/src/features/profile/useProfile', () => ({
  useAthleteProfileQuery: () => ({ data: { timezone: api.timezone } }),
}));
vi.mock('@/src/components/ActionSheet', () => ({ showActionSheet: vi.fn() }));
vi.mock('@/src/components/Spinner', () => ({ Spinner: Nothing }));
vi.mock('@/src/features/nutrition/api', () => api);
vi.mock('@/src/features/nutrition/nutritionSettingsApi', () => ({
  fetchNutritionSettings: fetchSettings,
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
  api.timezone = undefined;
  vi.setSystemTime(new Date(2026, 11, 24, 23, 59));
  api.fetchTodayNutrition.mockImplementation(async (date: string) => emptyNutritionDay(date));
  fetchSettings.mockResolvedValue({});
});
afterEach(() => vi.useRealTimers());

it('adds water to the new day once midnight has passed', async () => {
  show();
  await act(() => vi.advanceTimersByTimeAsync(2 * 60_000));
  expect(screen.getByText('Today')).toBeTruthy();
  fireEvent.click(screen.getByLabelText(/^Add 250.* hydration$/));
  await act(() => vi.advanceTimersByTimeAsync(0));
  expect(api.quickAddHydration).toHaveBeenCalledWith({
    date: '2026-12-25',
    volumeMl: 250,
    id: expect.any(String),
  });
});

it('keeps an earlier day that was picked', async () => {
  show();
  fireEvent.click(screen.getByLabelText('Previous day'));
  await act(() => vi.advanceTimersByTimeAsync(2 * 60_000));
  expect(screen.getAllByText(/Dec 23/).length).toBeGreaterThan(0);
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
  expect(api.quickAddHydration).toHaveBeenLastCalledWith({
    date: '2026-12-25',
    volumeMl: 250,
    id: expect.any(String),
  });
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

it('shows the confirmation of water and of a meal only on their day', async () => {
  show();
  await act(() => vi.advanceTimersByTimeAsync(0));
  let finish!: (value: object) => void;
  api.quickAddHydration.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
  fireEvent.click(screen.getByLabelText(/^Add 250.* hydration$/));
  fireEvent.change(screen.getByLabelText('Item Description (optional)'), {
    target: { value: 'Oats' },
  });
  fireEvent.click(screen.getByText('Log meal'));
  await act(() => vi.advanceTimersByTimeAsync(100));
  expect(screen.getByText('Logged — totals updated.')).toBeTruthy();

  await act(() => vi.advanceTimersByTimeAsync(2 * 60_000));
  await act(async () => finish({}));
  await act(() => vi.advanceTimersByTimeAsync(100));
  expect(screen.queryByText(/^Added 250/)).toBeNull();
  expect(screen.queryByText('Logged — totals updated.')).toBeNull();
  fireEvent.click(screen.getByLabelText('Previous day'));
  expect(screen.getByText(/^Added 250/)).toBeTruthy();
  expect(screen.getByText('Logged — totals updated.')).toBeTruthy();
});

it.each([
  ['the scheduled time once it is known', 1000, 9],
  ['the usual time when the schedule takes too long', 60_000, 7],
])('logs breakfast of an earlier day at %s', async (_name, delay, hour) => {
  fetchSettings.mockImplementation(
    () =>
      new Promise((resolve) =>
        setTimeout(() => resolve({ mealPattern: [{ name: 'Breakfast', time: '09:00' }] }), delay),
      ),
  );
  show();
  fireEvent.click(screen.getByLabelText('Previous day'));
  fireEvent.click(screen.getByLabelText('Breakfast'));
  fireEvent.change(screen.getByLabelText('Item Description (optional)'), {
    target: { value: 'Oats' },
  });
  fireEvent.click(screen.getByText('Log meal'));
  await act(() => vi.advanceTimersByTimeAsync(500));
  expect(api.logNutritionItem).not.toHaveBeenCalled();
  await act(() => vi.advanceTimersByTimeAsync(3000));
  expect(api.logNutritionItem).toHaveBeenCalledOnce();
  const { logged_at } = api.logNutritionItem.mock.calls[0]![0].items[0]!;
  expect(new Date(logged_at)).toEqual(new Date(2026, 11, 23, hour));
});

it('logs food and water on the profile day and interprets earlier meal times there', async () => {
  vi.setSystemTime(new Date('2026-03-30T06:30:00Z'));
  api.timezone = 'America/Los_Angeles';
  fetchSettings.mockResolvedValue({ mealPattern: [{ name: 'Breakfast', time: '09:15' }] });
  show();
  await act(() => vi.advanceTimersByTimeAsync(0));
  expect(api.fetchTodayNutrition).toHaveBeenCalledWith('2026-03-29');
  fireEvent.click(screen.getByLabelText(/^Add 250.* hydration$/));
  const log = async () => {
    fireEvent.click(screen.getByLabelText('Breakfast'));
    fireEvent.change(screen.getByLabelText('Item Description (optional)'), {
      target: { value: 'Oats' },
    });
    fireEvent.click(screen.getByText('Log meal'));
    await act(() => vi.advanceTimersByTimeAsync(50));
  };
  await log();
  expect(api.quickAddHydration).toHaveBeenCalledWith(
    expect.objectContaining({ date: '2026-03-29' }),
  );
  expect(api.logNutritionItem.mock.calls[0]?.[0]).toMatchObject({
    date: '2026-03-29',
    items: [{ logged_at: '2026-03-30T06:30:00.000Z' }],
  });
  fireEvent.click(screen.getByLabelText('Previous day'));
  await log();
  expect(api.logNutritionItem.mock.calls[1]?.[0]).toMatchObject({
    date: '2026-03-28',
    items: [{ logged_at: '2026-03-28T16:15:00.000Z' }],
  });
});

it('uses the saved drinking volumes in the tracker', async () => {
  fetchSettings.mockResolvedValue({ quickAddVolumes: [300, 600, 900] });
  show();
  await act(() => vi.advanceTimersByTimeAsync(10));
  expect(screen.getByLabelText(/^Add 300.* hydration$/)).toBeTruthy();
  expect(screen.queryByLabelText(/^Add 250.* hydration$/)).toBeNull();
});
