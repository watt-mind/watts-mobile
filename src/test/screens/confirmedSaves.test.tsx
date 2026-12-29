import { onlineManager, type QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock('@/src/api/client', () => ({ apiFetch }));

import {
  confirmPlannedChange,
  plannedDetailQueryKey,
  plannedFuelingQueryKey,
  UPCOMING_PLANNED_QUERY_KEY,
} from '@/src/features/activity/plannedCaches';
import {
  useCompletePlannedWorkout,
  usePlannedDetailQuery,
} from '@/src/features/activity/useActivity';
import { refreshToolChanges } from '@/src/features/coach/toolChanges';
import { useCreateEventMutation } from '@/src/features/events/useEvents';
import { GOALS_LIST_KEY } from '@/src/features/goals/goalCache';
import { useCreateGoalMutation } from '@/src/features/goals/useGoals';
import { OfflineWellnessFlush } from '@/src/features/log/OfflineWellnessFlush';
import {
  clearPendingWellnessCheckin,
  enqueueWellnessCheckin,
} from '@/src/features/log/offlineWellnessQueue';
import { DAILY_CHECKIN_QUERY_KEY, useSubmitDailyCheckin } from '@/src/features/log/useDailyCheckin';
import { useSaveWellnessCheckin, useTodayWellnessQuery } from '@/src/features/log/useLog';
import {
  useBodyMeasurementsQuery,
  useCreateBodyMeasurement,
} from '@/src/features/measurements/useMeasurements';
import { toSavedItemValues } from '@/src/features/nutrition/editNutritionItemForm';
import { pickTodayNutrition } from '@/src/features/nutrition/mapNutrition';
import { DEFAULT_NUTRITION_SETTINGS_FORM } from '@/src/features/nutrition/nutritionSettingsTypes';
import type { NutritionDayTotals } from '@/src/features/nutrition/types';
import {
  useDeleteNutritionItem,
  usePatchNutritionItem,
  usePatchNutritionNotes,
  useTodayNutritionQuery,
} from '@/src/features/nutrition/useNutrition';
import {
  NUTRITION_SETTINGS_KEY,
  useSaveNutritionSettings,
} from '@/src/features/nutrition/useNutritionSettings';
import {
  useMovePlannedMutation,
  usePatchPlannedWorkoutMutation,
  usePatchWeekMutation,
} from '@/src/features/plans/usePlans';
import { usePatchAthleteMetrics } from '@/src/features/profile/useProfile';
import { RECOVERY_CONTEXT_KEY, useUpdateJourneyEvent } from '@/src/features/recovery/useRecovery';
import { mapTodayPayload } from '@/src/features/today/mapTodayPayload';
import { todayQueryKey, useAcceptRecommendation } from '@/src/features/today/useToday';
import { createAppQueryClient } from '@/src/query/queryClient';

const json = (body: unknown) => new Response(JSON.stringify(body));
let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
);

beforeEach(() => {
  client = createAppQueryClient();
  apiFetch.mockReset();
});
afterEach(() => {
  client.clear();
  onlineManager.setOnline(true);
});

/** Answers writes with `body`; every read fails, as when the connection drops after the save. */
function answerWrites(body: unknown) {
  apiFetch.mockImplementation(async (_path: string, init?: { method?: string }) =>
    init?.method ? json(body) : new Response('{}', { status: 500 }),
  );
}

it('reads the list again when an entry is saved while it loads for the first time', async () => {
  const entry = {
    id: 'm1',
    metricKey: 'waist',
    value: 80,
    unit: 'cm',
    recordedAt: '2026-12-25T08:00:00.000Z',
  };
  let answerFirst = (_response: Response) => {};
  let reads = 0;
  apiFetch.mockImplementation((_path: string, init?: { method?: string }) => {
    if (init?.method) return Promise.resolve(json({ success: true, entry }));
    reads += 1;
    if (reads === 1) return new Promise((resolve) => (answerFirst = resolve));
    return Promise.resolve(json({ items: [entry], latestByMetric: { waist: entry } }));
  });
  const { result } = renderHook(
    () => ({ list: useBodyMeasurementsQuery(), create: useCreateBodyMeasurement() }),
    { wrapper },
  );
  await act(() =>
    result.current.create.mutateAsync({
      metricKey: 'waist',
      value: 80,
      unit: 'cm',
      recordedAt: entry.recordedAt,
    }),
  );
  await act(async () => answerFirst(json({ items: [], latestByMetric: {} })));
  await waitFor(() => expect(result.current.list.data?.items.map(({ id }) => id)).toEqual(['m1']));
});

it('starts a second edit of a food item from the first one', async () => {
  const stored = { id: 'i1', name: 'Oats', calories: 300.4, protein: 10.04, carbs: 50, fat: 5 };
  const key = ['nutrition', 'day', '2026-12-25'];
  const row = { id: 'n1', date: '2026-12-25', calories: 700, protein: 30, carbs: 90, fat: 20 };
  client.setQueryData(
    key,
    pickTodayNutrition({ nutrition: [{ ...row, breakfast: [stored] }] }, row.date),
  );
  const item = client.getQueryData<NutritionDayTotals>(key)!.items[0]!;
  expect(item.protein).toBe(10);
  const values = toSavedItemValues(item, { ...item, calories: 400 });
  expect(values).toEqual({ name: 'Oats', calories: 400, protein: 10.04, carbs: 50, fat: 5 });

  answerWrites({ success: true, mealType: 'breakfast', items: [{ ...stored, calories: 400 }] });
  const { result } = renderHook(() => usePatchNutritionItem(), { wrapper });
  await act(() =>
    result.current.mutateAsync({
      nutritionId: 'n1',
      date: row.date,
      payload: { action: 'update', mealType: 'breakfast', item: { id: 'i1', ...values } },
    }),
  );
  const day = client.getQueryData<NutritionDayTotals>(key)!;
  expect(day.items[0]).toMatchObject({ calories: 400, stored: { calories: 400, protein: 10.04 } });
  expect(day.calories).toBe(800);
});

it('starts a second edit of a recovery event from the first one', async () => {
  const event = {
    id: 'recovery:journey:e1',
    sourceRecordId: 'e1',
    kind: 'journey_event',
    severity: 3,
    startAt: '2026-12-25T08:00:00.000Z',
  };
  const other = { ...event, id: 'recovery:journey:e2', sourceRecordId: 'e2' };
  client.setQueryData(RECOVERY_CONTEXT_KEY, [event, other]);
  answerWrites({ id: 'e1' });
  const { result } = renderHook(() => useUpdateJourneyEvent(), { wrapper });
  await act(() =>
    result.current.mutateAsync({
      id: 'e1',
      payload: {
        timestamp: '2026-12-25T07:00:00.000Z',
        eventType: 'SYMPTOM',
        category: 'FATIGUE',
        severity: 8,
        description: 'Heavy legs',
      },
    }),
  );
  expect(client.getQueryData(RECOVERY_CONTEXT_KEY)).toMatchObject([
    { sourceRecordId: 'e2', severity: 3 },
    { sourceRecordId: 'e1', severity: 8, description: 'Heavy legs' },
  ]);
});

it('keeps the submitted answers of the check-in', async () => {
  const key = [...DAILY_CHECKIN_QUERY_KEY, '2026-12-25'];
  const checkin = { id: 'c1', status: 'COMPLETED', questions: [{ id: 'q', text: 'Rested?' }] };
  client.setQueryData(key, checkin);
  answerWrites({ ...checkin, questions: [{ id: 'q', text: 'Rested?', answer: 'YES' }] });
  const { result } = renderHook(() => useSubmitDailyCheckin(), { wrapper });
  await act(() => result.current.mutateAsync({ checkinId: 'c1', answers: { q: 'YES' } }));
  expect(client.getQueryData(key)).toMatchObject({ questions: [{ answer: 'YES' }] });
});

it('counts nutrition settings as saved when only reading them again fails', async () => {
  const settings = { ...DEFAULT_NUTRITION_SETTINGS_FORM, weightKg: 68 };
  client.setQueryData(NUTRITION_SETTINGS_KEY, settings);
  answerWrites({ success: true });
  const { result } = renderHook(() => useSaveNutritionSettings(), { wrapper });
  await act(() => result.current.mutateAsync({ ...DEFAULT_NUTRITION_SETTINGS_FORM, bmr: 1900 }));
  expect(client.getQueryData(NUTRITION_SETTINGS_KEY)).toEqual({ ...settings, bmr: 1900 });
});

it('settles a completed workout without waiting for the refresh', async () => {
  const listKey = [...UPCOMING_PLANNED_QUERY_KEY, '2026-12-25'];
  client.setQueryData(plannedDetailQueryKey('p1'), { id: 'p1', complianceActionable: true });
  client.setQueryData(listKey, [{ id: 'p1' }, { id: 'p2' }]);
  answerWrites({ success: true });
  const { result } = renderHook(() => useCompletePlannedWorkout('p1'), { wrapper });
  await act(() => result.current.mutateAsync(undefined));
  expect(client.getQueryData(plannedDetailQueryKey('p1'))).toMatchObject({
    completionStatus: 'COMPLETED',
    complianceActionable: false,
  });
  expect(client.getQueryData(listKey)).toEqual([
    { id: 'p1', completionStatus: 'COMPLETED' },
    { id: 'p2' },
  ]);
});

it('refreshes weight goals on a measurement save', async () => {
  client.setQueryData(GOALS_LIST_KEY, []);
  answerWrites({ success: true });
  const { result } = renderHook(() => useCreateBodyMeasurement(), { wrapper });
  const input = {
    unit: 'kg' as const,
    metricKey: 'weight',
    recordedAt: new Date().toISOString(),
    value: 79,
  };
  await act(() => result.current.mutateAsync(input));
  expect(client.getQueryState(GOALS_LIST_KEY)?.isInvalidated).toBe(true);
});

it('invalidates an outdated recommendation', async () => {
  client.setQueryData(todayQueryKey(), {});
  apiFetch.mockResolvedValueOnce(new Response('{}', { status: 409 }));
  const { result } = renderHook(() => useAcceptRecommendation(vi.fn()), { wrapper });
  await act(async () => {
    await expect(result.current.mutateAsync('r')).rejects.toMatchObject({ status: 409 });
  });
  expect(client.getQueryState(todayQueryKey())?.isInvalidated).toBe(true);
});

it.each(['race', 'goal', 'ftp', 'wellness'] as const)(
  'marks all inactive views stale after saving %s',
  async (kind) => {
    const keys = {
      race: [
        ['plans', 'week-sessions'],
        ['activity', 'upcoming'],
      ],
      goal: [
        ['events', 'list'],
        ['plans', 'active'],
      ],
      ftp: [plannedDetailQueryKey('p'), ['profile', 'sport-settings']],
      wellness: [
        ['profile', 'dashboard'],
        ['wellness', 'trend'],
        ['body-measurements'],
        ['nutrition', 'settings'],
      ],
    }[kind];
    for (const key of keys) client.setQueryData(key, {});
    answerWrites({ goal: { id: 'g' }, event: { id: 'e' }, profile: { ftp: 220 } });
    const { result } = renderHook(
      () => ({
        race: useCreateEventMutation(),
        goal: useCreateGoalMutation(),
        ftp: usePatchAthleteMetrics(),
        wellness: useSaveWellnessCheckin(),
      }),
      { wrapper },
    );
    const date = '2027-01-03';
    await act(async () => {
      const save = result.current;
      if (kind === 'race') await save.race.mutateAsync({ date, title: 'Spring' });
      if (kind === 'goal')
        await save.goal.mutateAsync({
          type: 'EVENT',
          title: 'Spring',
          eventData: { date, title: 'Spring' },
        });
      if (kind === 'ftp') await save.ftp.mutateAsync({ ftp: 220 });
      if (kind === 'wellness') await save.wellness.mutateAsync({ date, weight: 75 });
    });
    for (const key of keys) expect(client.getQueryState(key)?.isInvalidated).toBe(true);
    expect(apiFetch).toHaveBeenCalledTimes(1);
  },
);

it('shows a reopened ride even if every read after the move fails', async () => {
  const key = plannedDetailQueryKey('p');
  client.setQueryData(key, { id: 'p', completionStatus: 'SKIPPED', complianceActionable: false });
  answerWrites({ workout: { completionStatus: 'PENDING' } });
  const { result } = renderHook(() => useMovePlannedMutation(), { wrapper });
  await act(() =>
    result.current.mutateAsync({ id: 'p', sourceDate: '2027-01-03', date: '2027-01-05' }),
  );
  expect(client.getQueryData(key)).toMatchObject({
    date: '2027-01-05',
    completionStatus: 'PENDING',
    complianceActionable: true,
  });
});

it.each([true, false])(
  'shows only confirmed water after deleting lunch (server totals %s)',
  async (full) => {
    const date = '2026-12-25';
    const key = ['nutrition', 'day', date];
    const totals = { calories: 0, carbs: 0, protein: 0, fat: 0, waterMl: 350 };
    client.setQueryData(
      key,
      pickTodayNutrition(
        [{ id: 'n', date, waterMl: 750, lunch: [{ id: 'i', name: 'Egg', calories: 80 }] }],
        date,
      ),
    );
    answerWrites({ items: [], totals: full ? totals : undefined });
    const { result } = renderHook(
      () => ({ day: useTodayNutritionQuery(date), remove: useDeleteNutritionItem() }),
      { wrapper },
    );
    await act(() =>
      result.current.remove.mutateAsync({ nutritionId: 'n', date, mealType: 'lunch', itemId: 'i' }),
    );
    await waitFor(() => expect(result.current.day.data?.waterMl).toBe(full ? 350 : undefined));
    expect(apiFetch.mock.calls.some(([, init]) => !init?.method)).toBe(true);
  },
);

it('reads the schedule again after a move without an answer', async () => {
  const key = plannedDetailQueryKey('p');
  client.setQueryData(key, { id: 'p', date: '2027-01-03' });
  apiFetch.mockRejectedValueOnce(new TypeError('Network request failed'));
  const { result } = renderHook(() => useMovePlannedMutation(), { wrapper });
  await act(async () => {
    await expect(
      result.current.mutateAsync({ id: 'p', sourceDate: '2027-01-03', date: '2027-01-05' }),
    ).rejects.toThrow();
  });
  expect(client.getQueryState(key)?.isInvalidated).toBe(true);
  expect(apiFetch.mock.calls.filter(([, init]) => init?.method)).toHaveLength(1);
});

it.each([
  ['the answer is lost', () => Promise.reject(new TypeError('Network request failed'))],
  ['a repeated move is refused', async () => new Response('{}', { status: 409 })],
])('takes a move as done when %s and the workout is on the new day', async (_, answer) => {
  const key = plannedDetailQueryKey('p');
  client.setQueryData(key, { id: 'p', date: '2027-01-03', completionStatus: 'SKIPPED' });
  const stored = { id: 'p', date: '2027-01-05T00:00:00.000Z', completionStatus: 'PENDING' };
  apiFetch.mockImplementation((_path: string, init?: { method?: string }) =>
    init?.method ? answer() : Promise.resolve(new Response(JSON.stringify(stored))),
  );
  const { result } = renderHook(() => useMovePlannedMutation(), { wrapper });
  await act(() =>
    result.current.mutateAsync({ id: 'p', sourceDate: '2027-01-03', date: '2027-01-05' }),
  );
  expect(client.getQueryData(key)).toMatchObject({
    date: '2027-01-05',
    completionStatus: 'PENDING',
  });
});

it('refreshes linked goals and events after moving an imported race', async () => {
  const keys = [GOALS_LIST_KEY, ['events', 'list'], plannedDetailQueryKey('removed')];
  for (const key of keys) client.setQueryData(key, {});
  answerWrites({ workout: { category: 'RACE_A' } });
  const { result } = renderHook(() => useMovePlannedMutation(), { wrapper });
  await act(() =>
    result.current.mutateAsync({ id: 'p', sourceDate: '2027-01-03', date: '2027-01-05' }),
  );
  for (const key of keys) expect(client.getQueryState(key)?.isInvalidated).toBe(true);
});

it.each(['Web', 'Phone'])(
  'does not replay the title after a lost combined edit (%s)',
  async (title) => {
    apiFetch
      .mockRejectedValueOnce(new TypeError('Network request failed'))
      .mockResolvedValueOnce(json({ date: '2027-01-05', title }));
    const { result } = renderHook(() => usePatchPlannedWorkoutMutation(), { wrapper });
    await act(async () => {
      const saving = result.current.mutateAsync({
        id: 'p',
        input: { date: '2027-01-05', sourceDate: '2027-01-03', title: 'Phone' },
      });
      if (title === 'Web') await expect(saving).rejects.toMatchObject({ status: 409 });
      else await expect(saving).resolves.toMatchObject({ workout: { title } });
    });
    expect(apiFetch.mock.calls.filter(([, init]) => init?.method)).toHaveLength(1);
  },
);

it('keeps the connection error when a new title never arrived', async () => {
  apiFetch
    .mockRejectedValueOnce(new TypeError('Network request failed'))
    .mockResolvedValueOnce(json({ date: '2027-01-05', title: 'Old' }));
  const { result } = renderHook(() => usePatchPlannedWorkoutMutation(), { wrapper });
  await act(async () => {
    await expect(result.current.mutateAsync({ id: 'p', input: { title: 'New' } })).rejects.toThrow(
      'Network request failed',
    );
  });
});

it('refreshes finished coach writes once, including recovered tool results', () => {
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  const rows = [
    {
      id: 'm',
      role: 'tool',
      parts: [
        'log_nutrition_meal',
        'log_hydration_intake',
        'record_wellness_event',
        'update_training_availability',
        'get_current_time',
        'recommend_workout',
      ].map((toolName) => ({
        type: 'tool-' + toolName,
        state: 'output-available',
        output: { ok: true },
        toolCallId: toolName,
      })),
    },
  ];
  refreshToolChanges(client, 'room', rows);
  refreshToolChanges(client, 'room', rows);
  const keys = invalidate.mock.calls.map(([filter]) => filter?.queryKey);
  expect(keys.filter((key) => key?.[0] === 'nutrition')).toHaveLength(1);
  expect(keys).toEqual(expect.arrayContaining([['recovery-context'], ['plans', 'availability']]));
  expect(keys).not.toContainEqual([]);
  refreshToolChanges(client, 'room', [
    {
      id: 'analysis',
      role: 'tool',
      parts: [{ type: 'tool-result', toolName: 'analyze_activity', toolCallId: 'analysis' }],
    },
  ]);
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ['activity'] });
  refreshToolChanges(client, 'room', [
    {
      id: 'threshold',
      role: 'tool',
      parts: [{ type: 'tool-result', toolName: 'accept_recommendation', toolCallId: 'threshold' }],
    },
  ]);
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ['profile'] });
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ['plans'] });
  refreshToolChanges(client, 'room', [
    {
      id: 'new',
      role: 'tool',
      parts: [{ type: 'tool-result', toolName: 'save_new_data', toolCallId: 'new' }],
    },
  ]);
  expect(invalidate).toHaveBeenCalledWith({ queryKey: [] });
});

it.each([503, 400])('settles accepted advice after status %i', async (status) => {
  client.setQueryData(['activity', 'upcoming'], []);
  apiFetch
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          message: status === 400 ? 'Recommendation already accepted' : 'Unavailable',
        }),
        { status },
      ),
    )
    .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'r', userAccepted: true })));
  const { result } = renderHook(() => useAcceptRecommendation(vi.fn()), { wrapper });
  await act(async () => {
    await result.current.mutateAsync('r');
  });
  expect(client.getQueryState(['activity', 'upcoming'])?.isInvalidated).toBe(true);
});
it('does not offer to accept obsolete advice', () => {
  const raw = { id: 'r', analysisJson: { suggested_modifications: { description: 'Run' } } };
  expect(mapTodayPayload(raw).canAccept).toBe(true);
  expect(mapTodayPayload({ ...raw, canAccept: false }).canAccept).toBe(false);
});

it.each([404, 410, 503])(
  'only drops the offline session on definitive removal (%i)',
  async (status) => {
    client.setDefaultOptions({ queries: { retry: false, staleTime: Infinity } });
    const key = plannedDetailQueryKey('w');
    client.setQueryData(key, { title: 'Intervals' });
    client.setQueryData(['activity', 'upcoming'], []);
    apiFetch.mockResolvedValueOnce(new Response('{}', { status }));
    const { result } = renderHook(() => ({ ...usePlannedDetailQuery('w') }), { wrapper });
    await act(async () => {
      await result.current.refetch();
    });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.data?.title).toBe(status === 503 ? 'Intervals' : undefined);
    expect(client.getQueryState(['activity', 'upcoming'])?.isInvalidated).toBe(status !== 503);
  },
);

it('removes a refused optimistic value even if no value was accepted', async () => {
  const date = '2027-01-03';
  const key = ['wellness', 'today', date];
  client.setQueryData(key, { date, weight: 800, mood: 2 });
  await enqueueWellnessCheckin({ date, weight: 800 });
  apiFetch.mockResolvedValueOnce(new Response('{}', { status: 422 }));
  render(<OfflineWellnessFlush />, { wrapper });
  await waitFor(() => expect(client.getQueryState(key)?.isInvalidated).toBe(true));
  expect(client.getQueryData(key)).toMatchObject({ weight: null, mood: 2 });
});

it('forgets a confirmed deletion before the next offline launch', async () => {
  const client = createAppQueryClient();
  const keys = [plannedDetailQueryKey('gone'), plannedFuelingQueryKey('gone')];
  for (const queryKey of keys) client.setQueryData(queryKey, { id: 'gone' });
  await confirmPlannedChange(client, 'gone', null);
  for (const key of keys) expect(client.getQueryState(key)).toBeUndefined();
});

it('honours a reconnect while the previous check-in upload is failing', async () => {
  await enqueueWellnessCheckin({ date: '2027-01-02', weight: 69 });
  let fail!: (e: Error) => void;
  apiFetch
    .mockReturnValueOnce(
      new Promise((_, reject) => {
        fail = reject;
      }),
    )
    .mockResolvedValue(json({}));
  render(<OfflineWellnessFlush />, { wrapper });
  await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(1));
  await act(async () => onlineManager.setOnline(false));
  await act(async () => onlineManager.setOnline(true));
  fail(new TypeError('Network request failed'));
  await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(2));
});

it('confirms a week off after losing the answer and refreshes the schedule', async () => {
  client.setQueryData(UPCOMING_PLANNED_QUERY_KEY, []);
  apiFetch.mockRejectedValueOnce(new TypeError('timeout')).mockResolvedValueOnce(
    json({
      plan: { blocks: [{ weeks: [{ id: 'week', volumeTargetMinutes: 0, tssTarget: 0 }] }] },
    }),
  );
  const { result } = renderHook(usePatchWeekMutation, { wrapper });
  await act(async () => {
    await result.current.mutateAsync({
      weekId: 'week',
      input: { volumeTargetMinutes: 0, tssTarget: 0 },
    });
  });
  expect(client.getQueryState(UPCOMING_PLANNED_QUERY_KEY)?.isInvalidated).toBe(true);
});

it('settles an unanswered FTP change and updates power targets', async () => {
  const key = plannedDetailQueryKey('ride');
  client.setQueryData(key, {});
  apiFetch
    .mockRejectedValueOnce(new TypeError('timeout'))
    .mockResolvedValueOnce(json({ profile: { ftp: 250 } }));
  const { result } = renderHook(usePatchAthleteMetrics, { wrapper });
  await act(async () => {
    expect((await result.current.mutateAsync({ ftp: 250 })).ftp).toBe(250);
  });
  expect(client.getQueryState(key)?.isInvalidated).toBe(true);
});

it.each(['notes', 'presets'])('refreshes nutrition after a lost %s answer', async (kind) => {
  const key = kind === 'notes' ? ['nutrition', 'day', '2028-01-02'] : NUTRITION_SETTINGS_KEY;
  client.setQueryData(key, {});
  apiFetch.mockRejectedValueOnce(new TypeError('Network request failed'));
  const { result } = renderHook(
    () => ({ notes: usePatchNutritionNotes(), presets: useSaveNutritionSettings() }),
    { wrapper },
  );
  await act(async () => {
    await expect(
      kind === 'notes'
        ? result.current.notes.mutateAsync({ nutritionId: 'day', notes: 'Long ride' })
        : result.current.presets.mutateAsync({ quickAddVolumes: [300, 500, 700] }),
    ).rejects.toThrow();
  });
  expect(client.getQueryState(key)?.isInvalidated).toBe(true);
});

it.each([69, null])('verifies a lost check-in answer before queueing weight %s', async (weight) => {
  const date = '2028-02-21';
  client.setQueryData(['body-measurements'], { items: [] });
  apiFetch
    .mockRejectedValueOnce(new TypeError('Network request failed'))
    .mockResolvedValueOnce(json([{ date, id: 'day', weight }]));
  const { result } = renderHook(useSaveWellnessCheckin, { wrapper });
  await act(async () => {
    await expect(result.current.mutateAsync({ date, weight })).resolves.toEqual({
      queuedOffline: false,
    });
  });
  expect(client.getQueryState(['body-measurements'])?.isInvalidated).toBe(true);
});

it('keeps unsent fields over a later answer that only has the other fields', async () => {
  const date = new Date().toISOString().slice(0, 10);
  await enqueueWellnessCheckin({ date, weight: 69 });
  try {
    apiFetch.mockResolvedValueOnce(json([{ date, id: 'day', mood: 3, weight: 70 }]));
    const { result } = renderHook(() => useTodayWellnessQuery('UTC'), { wrapper });
    await waitFor(() => expect(result.current.data).toMatchObject({ mood: 3, weight: 69 }));
  } finally {
    await clearPendingWellnessCheckin();
  }
});
