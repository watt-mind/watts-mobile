import { onlineManager, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

const Nothing = vi.hoisted(() => () => null);
const fetchTodayNutrition = vi.hoisted(() => vi.fn());

vi.mock('expo-router', () => ({ router: { push: vi.fn() } }));
vi.mock('@/src/features/nutrition/api', () => ({
  quickAddHydration: vi.fn(),
  fetchTodayNutrition,
  fetchNextFuelingWindow: async () => null,
}));
vi.mock('@/src/features/profile/useProfile', () => ({
  useAthleteProfileQuery: () => ({ data: { nutritionTrackingEnabled: true } }),
}));
vi.mock('@/src/features/profile/mapProfile', () => ({ isNutritionTrackingEnabled: () => true }));
vi.mock('@/src/features/nutrition/useNutritionSettings', () => ({
  useNutritionSettingsQuery: () => ({ data: undefined }),
}));
vi.mock('@/src/features/nutrition/NutritionMacroExplainSheet', () => ({
  NutritionMacroExplainSheet: Nothing,
}));
vi.mock('@/src/components/Skeleton', () => ({ Skeleton: Nothing }));

import { NutritionGlance } from '@/src/features/nutrition/NutritionGlance';
import { createAppQueryClient } from '@/src/query/queryClient';

function show() {
  render(
    <QueryClientProvider client={createAppQueryClient()}>
      <NutritionGlance />
    </QueryClientProvider>,
  );
}

afterEach(() => onlineManager.setOnline(true));

it.each([
  ['offline', false],
  ['with an unreachable server', true],
])('says that the day could not be loaded %s', async (_case, online) => {
  onlineManager.setOnline(online);
  fetchTodayNutrition.mockRejectedValue(new TypeError('Network request failed'));
  show();
  expect(await screen.findByText('Could not load nutrition', {}, { timeout: 4000 })).toBeTruthy();
  expect(screen.queryByText('No meals logged yet today.')).toBeNull();
});

it('says that nothing was logged once an empty day is loaded', async () => {
  fetchTodayNutrition.mockResolvedValue({ isEmpty: true, hasGoals: false });
  show();
  expect(await screen.findByText('No meals logged yet today.')).toBeTruthy();
});
