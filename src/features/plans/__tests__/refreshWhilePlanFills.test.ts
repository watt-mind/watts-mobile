import { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));

vi.mock('@/src/api/client', () => ({ apiFetch }));

import { Alert } from 'react-native';

import { ACTIVE_PLAN_QUERY_KEY } from '@/src/features/activity/plannedCaches';

import { followActivation, refreshWhilePlanFills } from '../usePlans';

const client = new QueryClient();
const isStale = () => client.getQueryState(ACTIVE_PLAN_QUERY_KEY)?.isInvalidated;

beforeEach(() => {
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

it('offers to start the blocks that the server could not, until all are started', async () => {
  const alert = vi.spyOn(Alert, 'alert').mockImplementation(() => {});
  const startAgain = () => alert.mock.lastCall![2]!.at(-1)!.onPress!();
  let refused = ['b3'];
  const started: string[] = [];
  apiFetch.mockImplementation(async (path: string, init?: { body: string }) => {
    if (path !== '/api/plans/generate-block') return new Response('{"completed":true}');
    const { blockId } = JSON.parse(init!.body);
    if (refused.includes(blockId)) return new Response('{}', { status: 500 });
    started.push(blockId);
    return new Response(JSON.stringify({ jobId: `run-${blockId}` }));
  });

  followActivation(client, { jobIds: [], failedBlockIds: [] });
  expect(alert).not.toHaveBeenCalled();
  followActivation(client, { jobIds: ['run-b1'], failedBlockIds: ['b2', 'b3'] });
  expect(alert).toHaveBeenCalledTimes(1);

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
