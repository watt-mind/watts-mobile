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
  void refreshWhilePlanFills(client, 'run-1');
  await vi.advanceTimersByTimeAsync(60_000);
  expect(isStale()).toBe(false);
  completed = true;
  await vi.advanceTimersByTimeAsync(10_000);
  expect(isStale()).toBe(true);
});

it('refreshes the plan after a while when the server names no job', async () => {
  void refreshWhilePlanFills(client);
  expect(isStale()).toBe(false);
  await vi.advanceTimersByTimeAsync(30_000);
  expect(isStale()).toBe(true);
});
