import { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));

vi.mock('@/src/api/client', () => ({ apiFetch }));
vi.mock('expo-crypto', () => ({ randomUUID: () => crypto.randomUUID() }));

import { Alert } from 'react-native';

import { ACTIVE_PLAN_QUERY_KEY } from '@/src/features/activity/plannedCaches';

import { followActivation, refreshWhilePlanFills } from '../usePlans';

const client = new QueryClient();
const isStale = () => client.getQueryState(ACTIVE_PLAN_QUERY_KEY)?.isInvalidated;

beforeEach(() => {
  apiFetch.mockReset();
  vi.useFakeTimers();
  client.setQueryData(ACTIVE_PLAN_QUERY_KEY, {});
});

afterEach(() => vi.useRealTimers());

it('refreshes the plan once the job has ended', async () => {
  let completed = false;
  apiFetch.mockImplementation(async () => new Response(JSON.stringify({ completed })));
  void refreshWhilePlanFills(client, { jobId: 'run-1' });
  await vi.advanceTimersByTimeAsync(60_000);
  expect(isStale()).toBe(false);
  completed = true;
  await vi.advanceTimersByTimeAsync(10_000);
  expect(isStale()).toBe(true);
});

it('refreshes the plan after a while when the server names no job', async () => {
  void refreshWhilePlanFills(client, {});
  expect(isStale()).toBe(false);
  await vi.advanceTimersByTimeAsync(30_000);
  expect(isStale()).toBe(true);
});

it('refreshes the plan as each block ends, in whatever order', async () => {
  const running = new Set(['run-1', 'run-2']);
  apiFetch.mockImplementation(async (path: string) => {
    const jobId = path.split('jobId=')[1]!;
    return new Response(JSON.stringify({ completed: !running.has(jobId) }));
  });
  void refreshWhilePlanFills(client, { jobId: 'run-1', jobIds: ['run-1', 'run-2'] });

  running.delete('run-2');
  await vi.advanceTimersByTimeAsync(10_000);
  expect(isStale()).toBe(true);

  client.setQueryData(ACTIVE_PLAN_QUERY_KEY, {});
  await vi.advanceTimersByTimeAsync(5 * 60_000);
  expect(isStale()).toBe(false);
  running.delete('run-1');
  await vi.advanceTimersByTimeAsync(10_000);
  expect(isStale()).toBe(true);
});

describe('blocks without workouts', () => {
  const alert = vi.spyOn(Alert, 'alert').mockImplementation(() => {});
  const startAgain = () => alert.mock.lastCall![2]!.at(-1)!.onPress!();
  const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  const emptyBlock = (id: string) => ({ id, weeks: [{ id: `week-${id}`, workouts: [] }] });

  let plan: object | null;
  let refused: string[];
  let started: string[];
  let jobs: Record<string, object>;

  beforeEach(() => {
    alert.mockClear();
    plan = { id: 'p1', blocks: ['b1', 'b2', 'b3'].map(emptyBlock) };
    refused = [];
    started = [];
    jobs = {};
    apiFetch.mockImplementation(async (path: string, init?: { body: string }) => {
      if (path === '/api/plans/active') return answer({ plan });
      if (path !== '/api/plans/generate-block') {
        return answer(jobs[path.split('jobId=')[1]!] ?? { completed: true });
      }
      const { blockId } = JSON.parse(init!.body);
      if (refused.includes(blockId)) return answer({}, 500);
      started.push(blockId);
      return answer({ jobId: `again-${blockId}` });
    });
  });

  it('can be started again until the server takes all of them', async () => {
    followActivation(client, { jobIds: [], failedBlockIds: [] });
    await vi.advanceTimersByTimeAsync(0);
    expect(alert).not.toHaveBeenCalled();
    followActivation(client, { jobIds: ['run-b1'], failedBlockIds: ['b2', 'b3'] });
    await vi.advanceTimersByTimeAsync(0);
    expect(alert).toHaveBeenCalledTimes(1);

    refused = ['b3'];
    startAgain();
    await vi.advanceTimersByTimeAsync(0);
    expect(started).toEqual(['b2']);
    expect(alert).toHaveBeenCalledTimes(2);

    refused = [];
    startAgain();
    await vi.advanceTimersByTimeAsync(0);
    expect(started).toEqual(['b2', 'b3']);
    expect(alert).toHaveBeenCalledTimes(2);
  });

  const activation = {
    jobIds: ['run-b1', 'run-b2'],
    blockJobs: [
      { blockId: 'b1', jobId: 'run-b1' },
      { blockId: 'b2', jobId: 'run-b2' },
    ],
    failedBlockIds: ['b3'],
  };

  it('are offered together once all jobs have ended, also when their job failed', async () => {
    jobs['run-b1'] = { completed: false };
    jobs['run-b2'] = { status: 'FAILED', completed: true };
    followActivation(client, activation);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(alert).not.toHaveBeenCalled();

    jobs['run-b1'] = { completed: true };
    await vi.advanceTimersByTimeAsync(10_000);
    expect(alert).toHaveBeenCalledOnce();

    jobs['again-b2'] = { status: 'FAILED', completed: true };
    startAgain();
    await vi.advanceTimersByTimeAsync(0);
    expect(started).toEqual(['b3', 'b2']);
    expect(alert).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['the plan was replaced', { id: 'p2', blocks: [emptyBlock('b9')] }],
    ['the plan was ended', null],
    [
      'they were filled in another way',
      { id: 'p1', blocks: ['b2', 'b3'].map((id) => ({ id, weeks: [{ workouts: [{}] }] })) },
    ],
  ])('are not offered when %s meanwhile', async (_, planNow) => {
    jobs['run-b2'] = { status: 'CANCELED', completed: true };
    plan = planNow;
    followActivation(client, activation);
    await vi.advanceTimersByTimeAsync(0);
    expect(apiFetch).toHaveBeenCalledWith('/api/plans/active');
    expect(alert).not.toHaveBeenCalled();
  });
});

it('refreshes once for simultaneous job completions with no trailing duplicate', async () => {
  apiFetch.mockImplementation(async () => new Response(JSON.stringify({ completed: true })));
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  const done = refreshWhilePlanFills(client, { jobIds: ['a', 'b', 'c', 'd', 'e', 'f'] });
  await vi.advanceTimersByTimeAsync(10000);
  await done;
  expect(
    invalidate.mock.calls.filter(
      ([filter]) =>
        (filter?.queryKey?.[0] === 'plans' && filter.queryKey[1] === undefined) ||
        filter?.queryKey === ACTIVE_PLAN_QUERY_KEY,
    ),
  ).toHaveLength(1);
  invalidate.mockRestore();
});
