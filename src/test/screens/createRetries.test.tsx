import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';

import { useCreateEventMutation } from '@/src/features/events/useEvents';
import { useCreateGoalMutation } from '@/src/features/goals/useGoals';
import { useCreateBodyMeasurement } from '@/src/features/measurements/useMeasurements';
import { useQuickAddHydration } from '@/src/features/nutrition/useNutrition';
import { useCreatePlannedWorkoutMutation } from '@/src/features/plans/usePlans';
import { useCreateJourneyEvent } from '@/src/features/recovery/useRecovery';
import { clearPendingCreations, reserveCreation } from '@/src/lib/pendingCreations';
import { createAppQueryClient } from '@/src/query/queryClient';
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

it('edits a saved workout instead of adding a second ride after a lost response', async () => {
  const client = createAppQueryClient();
  const { result } = renderHook(useCreatePlannedWorkoutMutation, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
  const input = { date: '2027-01-03', title: 'Coffee', durationSec: 3600, type: 'Ride' };
  let id = '';
  apiFetch
    .mockReset()
    .mockImplementationOnce(async (_path, init) => {
      id = JSON.parse(init.body).creationId;
      throw new TypeError('timeout');
    })
    .mockImplementationOnce(async () => Response.json({ ...input, id, title: 'New title' }))
    .mockImplementationOnce(async () =>
      Response.json({ workout: { ...input, id, durationSec: 4500 } }),
    );
  await act(async () => {
    await expect(result.current.mutateAsync(input)).rejects.toThrow('timeout');
    await result.current.mutateAsync({ ...input, durationSec: 4500 });
  });
  const [path, init] = apiFetch.mock.calls[2]!;
  expect(path).toBe('/api/planned-workouts/' + id);
  expect(init.method).toBe('PATCH');
  expect(JSON.parse(init.body)).toEqual({ durationSec: 4500, sourceDate: input.date });
});

it('carries a missing receipt across clients and retires it only on a server read', async () => {
  const input = { date: '2027-02-01', volumeMl: 300 };
  const ids: string[] = [];
  apiFetch.mockReset().mockImplementation(async (_path, init) => {
    ids.push(JSON.parse(init.body).id);
    throw new TypeError('timeout');
  });
  for (let i = 0; i < 3; i++) {
    const client = createAppQueryClient();
    const { result, unmount } = renderHook(useQuickAddHydration, {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });
    await act(async () => {
      await expect(result.current.mutateAsync(input)).rejects.toThrow('timeout');
    });
    const queryKey = ['nutrition', 'day', input.date];
    const day = { items: [{ id: ids[0] }] };
    if (i === 0) client.setQueryData(queryKey, day);
    if (i === 1) await client.fetchQuery({ queryKey, queryFn: async () => day });
    unmount();
  }
  expect(ids[1]).toBe(ids[0]);
  expect(ids[2]).not.toBe(ids[0]);
  await clearPendingCreations();
});

it('keeps the original measurement time when a retry corrects its value', async () => {
  const client = createAppQueryClient();
  const { result } = renderHook(useCreateBodyMeasurement, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
  const input = {
    recordedAt: '2027-01-03T08:00:00Z',
    metricKey: 'waist',
    unit: 'cm' as const,
    value: 80,
  };
  let sourceRefId = '';
  apiFetch
    .mockReset()
    .mockImplementationOnce(async (_path, init) => {
      sourceRefId = JSON.parse(init.body).entryId;
      throw new TypeError('timeout');
    })
    .mockImplementationOnce(async () =>
      Response.json({ items: [{ ...input, id: 'saved', sourceRefId }] }),
    )
    .mockResolvedValueOnce(Response.json({ success: true }));
  await act(async () => {
    await expect(result.current.mutateAsync(input)).rejects.toThrow('timeout');
    await result.current.mutateAsync({ ...input, recordedAt: '2027-01-03T08:02:00Z', value: 82 });
  });
  const [path, init] = apiFetch.mock.calls[2]!;
  expect(path).toBe('/api/body-measurements/saved');
  expect(init.method).toBe('PATCH');
  expect(JSON.parse(init.body)).toMatchObject({ value: 82, recordedAt: input.recordedAt });
});

it('stops reporting failure when another screen confirms the drink', async () => {
  const client = createAppQueryClient();
  const { result } = renderHook(useQuickAddHydration, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
  const date = '2027-01-03';
  let id = '';
  apiFetch.mockReset().mockImplementationOnce(async (_path, init) => {
    id = JSON.parse(init.body).id;
    throw new TypeError('timeout');
  });
  await act(async () => {
    await expect(result.current.mutateAsync({ date, volumeMl: 250 })).rejects.toThrow('timeout');
  });
  await waitFor(() => expect(result.current.isError).toBe(true));
  await act(async () => {
    await client.fetchQuery({
      queryKey: ['nutrition', 'day', date],
      queryFn: async () => ({ date, items: [{ id }] }),
    });
  });
  await waitFor(() => expect(result.current.isError).toBe(false));
});

it('recognizes only a new matching block when a server assigns its own ID', async () => {
  const client = createAppQueryClient();
  const input = { name: 'Base', type: 'BASE', primaryFocus: 'Ride', durationWeeks: 3 };
  const attempt = {
    kind: 'block',
    key: 'test',
    id: 'local',
    entry: { planId: 'p', input, previous: ['old'] },
  };
  await reserveCreation(attempt);
  const read = (ids: string[]) =>
    client.fetchQuery({
      queryKey: ['plans', 'active'],
      staleTime: 0,
      queryFn: async () => ({ plan: { id: 'p', blocks: ids.map((id) => ({ ...input, id })) } }),
    });
  await read(['old']);
  expect((await reserveCreation({ ...attempt, id: 'next' })).id).toBe('local');
  await read(['old', 'new']);
  expect((await reserveCreation({ ...attempt, id: 'next' })).id).toBe('next');
  await clearPendingCreations();
});

it('allows different symptoms at the same instant without moving their time', async () => {
  const client = createAppQueryClient();
  const { result } = renderHook(useCreateJourneyEvent, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
  client.setQueryData(['recovery-context', 7], []);
  const payload = {
    timestamp: '2027-01-03T08:00:00.999Z',
    eventType: 'SYMPTOM' as const,
    category: 'FATIGUE' as const,
    severity: 4,
  };
  apiFetch
    .mockReset()
    .mockImplementation(async (_path, init) =>
      Response.json({ id: JSON.parse(init.body).creationId }),
    );
  await act(async () => {
    await result.current.mutateAsync({ ...payload, description: 'First' });
    await result.current.mutateAsync({ ...payload, description: 'Second' });
  });
  const requests = apiFetch.mock.calls.map(([, init]) => JSON.parse(init.body));
  expect(requests.map((r) => r.timestamp)).toEqual([payload.timestamp, payload.timestamp]);
  expect(requests[0].creationId).not.toBe(requests[1].creationId);
});
