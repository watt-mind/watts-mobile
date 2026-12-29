import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';

import { useCreateEventMutation } from '@/src/features/events/useEvents';
import { useCreateGoalMutation } from '@/src/features/goals/useGoals';
import { useQuickAddHydration } from '@/src/features/nutrition/useNutrition';
import { useCreatePlannedWorkoutMutation } from '@/src/features/plans/usePlans';
const apiFetch = vi.hoisted(() => vi.fn());
vi.mock('@/src/api/client', () => ({ apiFetch }));
it.each(['race', 'goal', 'drink', 'workout'])(
  'reuses the UUID of an unconfirmed %s only until success',
  async (kind) => {
    const client = new QueryClient();
    const { result } = renderHook(
      () => {
        const race = useCreateEventMutation();
        const goal = useCreateGoalMutation();
        const drink = useQuickAddHydration();
        const workout = useCreatePlannedWorkoutMutation();
        return () => {
          const date = '2026-03-10';
          if (kind === 'workout')
            return workout.mutateAsync({ date, title: 'Ride', type: 'Ride', durationSec: 3600 });
          if (kind === 'drink') return drink.mutateAsync({ date, volumeMl: 250 });
          if (kind === 'race') return race.mutateAsync({ date, title: 'Race' });
          return goal.mutateAsync({ title: 'Goal', type: 'EVENT' } as Parameters<
            typeof goal.mutateAsync
          >[0]);
        };
      },
      {
        wrapper: ({ children }: { children: ReactNode }) => (
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        ),
      },
    );
    const ids: string[] = [];
    apiFetch.mockImplementation(async (_path, init) => {
      ids.push(JSON.parse(init.body)[kind === 'workout' ? 'creationId' : 'id']);
      if (ids.length === 1) throw new TypeError('timeout');
      return {
        ok: true,
        json: async () => ({ event: { id: 'e' }, goal: { id: 'g' }, totalWaterMl: 250 }),
      };
    });
    await act(async () => {
      await expect(result.current()).rejects.toThrow('timeout');
      await result.current();
      await result.current();
    });
    expect(ids[0]).toMatch(/^[a-f0-9-]{36}$/);
    expect(ids[1]).toBe(ids[0]);
    expect(ids[2]).not.toBe(ids[0]);
  },
);
