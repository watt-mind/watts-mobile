import AsyncStorage from '@react-native-async-storage/async-storage';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { Alert } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useCreateEventMutation } from '@/src/features/events/useEvents';
import type { CreateGoalInput } from '@/src/features/goals/types';
import { useCreateGoalMutation } from '@/src/features/goals/useGoals';
import { useCreateBodyMeasurement } from '@/src/features/measurements/useMeasurements';
import { useQuickAddHydration } from '@/src/features/nutrition/useNutrition';
import { useBlockMutations, useCreatePlannedWorkoutMutation } from '@/src/features/plans/usePlans';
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

const answer = (label: string) =>
  vi
    .spyOn(Alert, 'alert')
    .mockImplementation((_title, _text, buttons) =>
      buttons?.find((button) => button.text === label)?.onPress?.(),
    );

function render<T>(hook: () => T, client = createAppQueryClient()) {
  return renderHook(hook, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  }).result;
}

describe('measurements', () => {
  const input = {
    recordedAt: '2027-01-03T12:00:00Z',
    metricKey: 'waist',
    unit: 'cm' as const,
    value: 80,
  };
  let sent: { method: string; body: Record<string, unknown> }[] = [];
  let items: object[] = [];
  let isOffline = false;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse(input.recordedAt) });
    await clearPendingCreations();
    sent = [];
    items = [];
    isOffline = true;
    apiFetch.mockReset().mockImplementation(async (_path, init) => {
      if (!init?.method) return Response.json({ items });
      sent.push({ method: init.method, body: JSON.parse(init.body) });
      if (isOffline) throw new TypeError('timeout');
      return Response.json({ success: true });
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const fail = (result: { current: ReturnType<typeof useCreateBodyMeasurement> }, value = 80) =>
    act(async () => {
      await expect(result.current.mutateAsync({ ...input, value })).rejects.toThrow('timeout');
    });
  const refresh = (client: ReturnType<typeof createAppQueryClient>) =>
    client.fetchQuery({ queryKey: ['body-measurements'], queryFn: async () => ({ items }) });

  it('corrects the unconfirmed value with its original time when asked to', async () => {
    const alert = answer('Save changes');
    const result = render(useCreateBodyMeasurement);
    await fail(result);
    isOffline = false;
    items = [{ ...input, id: 'saved', sourceRefId: sent[0]!.body.entryId }];
    await act(async () => {
      await result.current.mutateAsync({
        ...input,
        recordedAt: '2027-01-03T12:02:00Z',
        value: 82,
      });
    });
    expect(alert).toHaveBeenCalledTimes(1);
    expect(sent[1]).toMatchObject({
      method: 'PATCH',
      body: { value: 82, recordedAt: input.recordedAt },
    });
  });

  it('adds the next value once a refresh has shown the first one', async () => {
    const client = createAppQueryClient();
    const alert = answer('Save changes');
    const result = render(useCreateBodyMeasurement, client);
    await fail(result);
    isOffline = false;
    items = [{ ...input, id: 'saved', sourceRefId: sent[0]!.body.entryId }];
    await refresh(client);
    const next = { ...input, recordedAt: '2027-01-04T12:00:00Z', value: 81 };
    await act(async () => {
      await result.current.mutateAsync(next);
    });
    expect(alert).not.toHaveBeenCalled();
    expect(sent[1]).toMatchObject({ method: 'POST', body: next });
    expect(sent[1]!.body.entryId).not.toBe(sent[0]!.body.entryId);
  });

  it('saves the same value and another metric under their own day', async () => {
    await fail(render(useCreateBodyMeasurement));
    isOffline = false;
    vi.setSystemTime(Date.parse('2027-01-04T12:00:00Z'));
    const next = { ...input, recordedAt: '2027-01-04T12:00:00Z' };
    const result = render(useCreateBodyMeasurement);
    await act(async () => {
      await result.current.mutateAsync(next);
      await result.current.mutateAsync({ ...next, metricKey: 'hips' });
    });
    expect(sent.slice(1).map(({ body }) => [body.metricKey, body.recordedAt])).toEqual([
      ['waist', next.recordedAt],
      ['hips', next.recordedAt],
    ]);
  });

  it('saves the same value again from a sheet that was opened again', async () => {
    const client = createAppQueryClient();
    const { result, rerender } = renderHook(({ opened }) => useCreateBodyMeasurement(opened), {
      initialProps: { opened: 1 },
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });
    await fail(result);
    isOffline = false;
    items = [{ ...input, id: 'saved', sourceRefId: sent[0]!.body.entryId }];
    await refresh(client);
    rerender({ opened: 2 });
    await act(async () => {
      await result.current.mutateAsync(input);
    });
    expect(sent[1]!.body.entryId).not.toBe(sent[0]!.body.entryId);
  });

  it('reports an entry that cannot be looked up only once', async () => {
    answer('Save changes');
    const result = render(useCreateBodyMeasurement);
    await fail(result);
    isOffline = false;
    items = Array.from({ length: 500 }, (_, i) => ({ ...input, id: 'old' + i }));
    await act(async () => {
      const next = { ...input, value: 82 };
      await expect(result.current.mutateAsync(next)).rejects.toThrow('Check the previous entry');
      await result.current.mutateAsync(next);
    });
    expect(sent.at(-1)).toMatchObject({ method: 'POST', body: { value: 82 } });
  });

  it('asks once about abandoned attempts and never blocks a new entry', async () => {
    const alert = answer('Save as new');
    await fail(render(useCreateBodyMeasurement), 80);
    await fail(render(useCreateBodyMeasurement), 81);
    isOffline = false;
    const result = render(useCreateBodyMeasurement);
    await act(async () => {
      await result.current.mutateAsync({ ...input, value: 82 });
      await result.current.mutateAsync({ ...input, value: 83 });
    });
    expect(alert).toHaveBeenCalledTimes(2);
    expect(sent.map(({ body }) => body.value)).toEqual([80, 81, 82, 83]);
  });

  it('saves although the stored attempts are damaged', async () => {
    await AsyncStorage.setItem('watts.pendingCreations.v1', '{broken');
    isOffline = false;
    const result = render(useCreateBodyMeasurement);
    await act(async () => {
      await result.current.mutateAsync(input);
    });
    expect(sent).toHaveLength(1);
  });
});

it('repeats an event that a refresh has confirmed, and clears what was emptied', async () => {
  const client = createAppQueryClient();
  const result = render(useCreateEventMutation, client);
  const input = { date: '2027-05-01', title: 'Race', location: 'Wrong town' };
  const posts: Record<string, unknown>[] = [];
  apiFetch.mockReset().mockImplementation(async (_path, init) => {
    if (!init?.method) return Response.json({ ...input, id: posts[0]!.id });
    const body = JSON.parse(init.body);
    posts.push(body);
    if (posts.length < 3) throw new TypeError('timeout');
    return Response.json({ event: body });
  });
  const fail = () =>
    act(async () => {
      await expect(result.current.mutateAsync(input)).rejects.toThrow('timeout');
    });
  await fail();
  await client.fetchQuery({
    queryKey: ['events', 'list'],
    queryFn: async () => [{ ...input, id: posts[0]!.id }],
  });
  await fail();
  expect(posts[1]!.id).toBe(posts[0]!.id);
  await act(async () => {
    await result.current.mutateAsync({ date: input.date, title: input.title });
  });
  expect(posts[2]).toMatchObject({ title: 'Race', location: '' });
});

describe('corrections whose answer was lost too', () => {
  const ride = { date: '2027-01-03', title: 'Coffee', durationSec: 3600, type: 'Ride' };
  let stored: Record<string, unknown> | undefined;
  let losses = 0;
  let posts = 0;

  beforeEach(async () => {
    await clearPendingCreations();
    stored = undefined;
    losses = 2;
    posts = 0;
    apiFetch.mockReset().mockImplementation(async (_path, init) => {
      if (!init?.method) return Response.json(stored);
      const { creationId, sourceDate, ...body } = JSON.parse(init.body);
      if (init.method === 'POST') {
        posts += 1;
        stored = { ...body, id: creationId };
      } else stored = { ...stored, ...body };
      if (losses-- > 0) throw new TypeError('timeout');
      return Response.json({ workout: stored });
    });
  });

  async function loseTwo(result: { current: ReturnType<typeof useCreatePlannedWorkoutMutation> }) {
    const server = apiFetch.getMockImplementation()!;
    await act(async () => {
      await expect(result.current.mutateAsync(ride)).rejects.toThrow('timeout');
      // The check after the correction gets no answer either.
      let reads = 0;
      apiFetch.mockImplementation(async (path, init) => {
        if (!init?.method && ++reads > 1) throw new TypeError('timeout');
        return server(path, init);
      });
      await expect(result.current.mutateAsync({ ...ride, durationSec: 4500 })).rejects.toThrow(
        'timeout',
      );
      apiFetch.mockImplementation(server);
    });
    expect(stored).toMatchObject({ durationSec: 4500 });
  }

  it('saves a value that was changed back', async () => {
    const result = render(useCreatePlannedWorkoutMutation);
    await loseTwo(result);
    await act(async () => {
      await result.current.mutateAsync(ride);
    });
    expect(stored).toMatchObject({ durationSec: 3600 });
    expect(posts).toBe(1);
  });

  it('finds the corrected entry from a form that was opened again', async () => {
    await loseTwo(render(useCreatePlannedWorkoutMutation));
    const result = render(useCreatePlannedWorkoutMutation);
    await act(async () => {
      await result.current.mutateAsync({ ...ride, durationSec: 4500 });
    });
    expect(posts).toBe(1);
  });

  it.each([true, false])('adds a corrected block once, server knows ids: %s', async (knowsIds) => {
    answer('Save changes');
    const client = createAppQueryClient();
    const result = render(useBlockMutations, client);
    const input = { name: 'Build', type: 'BUILD', primaryFocus: 'Ride', durationWeeks: 2 };
    const blocks: Record<string, unknown>[] = [];
    apiFetch.mockReset().mockImplementation(async (_path, init) => {
      if (!init?.method) return Response.json({ plan: { id: 'p', blocks } });
      const { creationId, ...body } = JSON.parse(init.body);
      if (init.method === 'POST') blocks.push({ ...body, id: knowsIds ? creationId : 'server' });
      else Object.assign(blocks[0]!, body);
      return Response.json(blocks.at(-1));
    });
    const server = apiFetch.getMockImplementation()!;
    const offline = async (path: string, init?: { method?: string }) => {
      if (init?.method) await server(path, init);
      throw new TypeError('timeout');
    };
    const save = (durationWeeks: number) =>
      result.current.create.mutateAsync({ planId: 'p', input: { ...input, durationWeeks } });
    client.setQueryData(['plans', 'active'], { plan: { id: 'p', blocks: [] } });
    await act(async () => {
      apiFetch.mockImplementation(offline);
      await expect(save(2)).rejects.toThrow('timeout');
      apiFetch.mockImplementation(async (path, init) =>
        init?.method ? offline(path, init) : server(path, init),
      );
      await expect(save(3)).rejects.toThrow('timeout');
      apiFetch.mockImplementation(server);
      await client.fetchQuery({
        queryKey: ['plans', 'active'],
        staleTime: 0,
        queryFn: async () => ({ plan: { id: 'p', blocks: structuredClone(blocks) } }),
      });
      await save(3);
    });
    expect(blocks).toMatchObject([{ durationWeeks: 3 }]);
  });
});

it('sends what belongs to a corrected goal: start value, and that the race type was picked', async () => {
  const goal = { title: 'Goal', startValue: 50, targetValue: 60, metric: 'FTP' };
  const race = { title: 'Goal', eventIds: ['race'], raceTypeChosen: true, eventType: 'Marathon' };
  let id = '';
  const patches: Record<string, unknown>[] = [];
  apiFetch.mockReset().mockImplementation(async (_path, init) => {
    if (!init?.method) return Response.json([{ id, title: 'Goal' }]);
    const body = JSON.parse(init.body);
    if (init.method === 'POST') {
      id = body.id;
      throw new TypeError('timeout');
    }
    patches.push(body);
    return Response.json({ goal: { id, title: 'Goal' } });
  });
  for (const [first, change] of [
    [{ ...goal, type: 'PERFORMANCE' as const }, { metric: 'VO2' }],
    [{ ...race, type: 'EVENT' as const }, { eventType: 'Gravel' }],
  ] as const) {
    const result = render(useCreateGoalMutation);
    await act(async () => {
      await expect(result.current.mutateAsync(first as CreateGoalInput)).rejects.toThrow('timeout');
      await result.current.mutateAsync({ ...first, ...change } as CreateGoalInput);
    });
  }
  expect(patches).toEqual([
    { metric: 'VO2', startValue: 50, currentValue: 50 },
    { eventType: 'Gravel', raceTypeChosen: true },
  ]);
});

it('unlinks the race of a goal when another race is entered instead', async () => {
  const result = render(useCreateGoalMutation);
  const goal = { type: 'EVENT' as const, title: 'Goal' };
  let id = '';
  const patches: Record<string, unknown>[] = [];
  apiFetch.mockReset().mockImplementation(async (_path, init) => {
    if (!init?.method) return Response.json([{ ...goal, id, events: [{ id: 'race' }] }]);
    const body = JSON.parse(init.body);
    if (init.method === 'POST') {
      id = body.id;
      throw new TypeError('timeout');
    }
    patches.push(body);
    return Response.json({ goal: { ...goal, id } });
  });
  const eventData = { title: 'Other', date: '2027-06-01' };
  await act(async () => {
    await expect(
      result.current.mutateAsync({ ...goal, eventIds: ['race'], eventId: 'race' }),
    ).rejects.toThrow('timeout');
    await result.current.mutateAsync({ ...goal, eventData });
  });
  expect(patches).toEqual([{ eventIds: [], eventId: null, eventData }]);
});

it('counts the same glass from two screens at once twice', async () => {
  const today = render(useQuickAddHydration);
  const nutrition = render(useQuickAddHydration);
  const input = { date: '2027-01-05', volumeMl: 250 };
  const ids: string[] = [];
  let finish = () => {};
  const slow = new Promise<void>((resolve) => (finish = resolve));
  apiFetch.mockReset().mockImplementation(async (_path, init) => {
    ids.push(JSON.parse(init.body).id);
    await slow;
    return Response.json({ totalWaterMl: 500 });
  });
  await act(async () => {
    const first = today.current.mutateAsync(input);
    const second = nutrition.current.mutateAsync(input);
    await vi.waitFor(() => expect(ids).toHaveLength(2));
    finish();
    await Promise.all([first, second]);
  });
  expect(ids[0]).not.toBe(ids[1]);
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
    at: Date.now(),
  };
  const form = {};
  await reserveCreation(attempt, form);
  const read = (ids: string[]) =>
    client.fetchQuery({
      queryKey: ['plans', 'active'],
      staleTime: 0,
      queryFn: async () => ({ plan: { id: 'p', blocks: ids.map((id) => ({ ...input, id })) } }),
    });
  await read(['old']);
  expect((await reserveCreation({ ...attempt, id: 'next' }, form)).id).toBe('local');
  await read(['old', 'new']);
  expect((await reserveCreation({ ...attempt, id: 'next' }, form)).id).toBe('next');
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
