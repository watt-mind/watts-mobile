import { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));

vi.mock('@/src/api/client', () => ({ apiFetch }));

import { ACTIVE_PLAN_QUERY_KEY } from '@/src/features/activity/plannedCaches';

import { refreshWhilePlanFills } from '../usePlans';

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

it('follows the job of every block', async () => {
  const running = new Set(['run-1', 'run-2']);
  apiFetch.mockImplementation(async (path: string) => {
    const jobId = path.split('jobId=')[1]!;
    return new Response(JSON.stringify({ completed: !running.has(jobId) }));
  });
  void refreshWhilePlanFills(client, { jobId: 'run-1', jobIds: ['run-1', 'run-2'] });

  running.delete('run-1');
  await vi.advanceTimersByTimeAsync(10_000);
  expect(isStale()).toBe(true);

  client.setQueryData(ACTIVE_PLAN_QUERY_KEY, {});
  await vi.advanceTimersByTimeAsync(5 * 60_000);
  expect(isStale()).toBe(false);
  running.delete('run-2');
  await vi.advanceTimersByTimeAsync(10_000);
  expect(isStale()).toBe(true);
});
