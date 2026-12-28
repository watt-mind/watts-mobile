import { QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ fetchTodayNutrition: vi.fn(), logNutritionItem: vi.fn() }));
const fetchNutritionSettings = vi.hoisted(() => vi.fn());
vi.mock('@/src/features/nutrition/api', () => api);
vi.mock('@/src/features/nutrition/nutritionSettingsApi', () => ({ fetchNutritionSettings }));
vi.mock('@/src/features/nutrition/useNutritionSettings', () => ({
  NUTRITION_SETTINGS_KEY: ['nutrition', 'settings'],
}));

import { emptyQuickLogForm } from '@/src/features/nutrition/mapNutrition';
import { useLogNutritionItem } from '@/src/features/nutrition/useLogNutritionItem';
import { createAppQueryClient } from '@/src/query/queryClient';

const settings = (time: string) => ({ mealPattern: [{ name: 'Breakfast', time }] });

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 25, 12));
  api.logNutritionItem.mockReset();
  api.fetchTodayNutrition.mockResolvedValue({});
});
afterEach(() => vi.useRealTimers());

async function logYesterdaysBreakfast(refreshMs: number) {
  const client = createAppQueryClient();
  client.setQueryData(['nutrition', 'settings'], settings('07:00'));
  await vi.advanceTimersByTimeAsync(60_000);
  fetchNutritionSettings.mockImplementation(
    () => new Promise((resolve) => setTimeout(() => resolve(settings('09:30')), refreshMs)),
  );
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(() => useLogNutritionItem(), { wrapper });
  const form = { ...emptyQuickLogForm(), name: 'Oats', meal: 'BREAKFAST' as const };
  act(() => result.current.mutate({ form, date: '2026-12-24', now: new Date() }));
  await act(async () => void (await vi.advanceTimersByTimeAsync(5000)));
  expect(api.logNutritionItem).toHaveBeenCalledOnce();
  return JSON.stringify(api.logNutritionItem.mock.calls[0]);
}

it('waits for meal times that are being refreshed', async () => {
  const at = new Date(2026, 11, 24, 9, 30).toISOString();
  expect(await logYesterdaysBreakfast(1000)).toContain(at);
});

it('uses the known meal times when the refresh takes too long', async () => {
  const at = new Date(2026, 11, 24, 7).toISOString();
  expect(await logYesterdaysBreakfast(60_000)).toContain(at);
});

it('replays the exact meal until confirmed', async () => {
  const client = createAppQueryClient();
  const { result } = renderHook(() => useLogNutritionItem(), {
    wrapper: ({ children }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
  const save = () =>
    result.current.mutateAsync({
      date: '2026-12-25',
      now: new Date(),
      form: { ...emptyQuickLogForm(), name: 'Soup' },
    });
  api.logNutritionItem.mockRejectedValueOnce(Error());
  await act(async () => {
    await save().catch(() => {});
    await vi.advanceTimersByTimeAsync(5000);
    await save();
    await save();
  });
  const [a, b, c] = api.logNutritionItem.mock.calls;
  expect(a![0].requestId).toBeTruthy();
  expect(b![0]).toEqual(a![0]);
  expect(c![0].requestId).not.toBe(a![0].requestId);
});
