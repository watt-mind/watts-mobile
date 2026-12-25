import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TZ_AUCKLAND, TZ_NEW_YORK } from '@/src/test/timezone';

import {
  fetchPlannedForActivityGlance,
  fetchUpcomingPlanned,
  fetchWorkoutsForActivityGlance,
} from '../api';

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));

vi.mock('@/src/api/client', () => ({ apiFetch }));

const range = () => {
  const params = new URL(apiFetch.mock.calls[0]![0], 'https://example.test').searchParams;
  return [params.get('startDate'), params.get('endDate')];
};

describe.each([TZ_NEW_YORK, TZ_AUCKLAND])('ranges in %s', (tz) => {
  beforeEach(() => {
    vi.stubEnv('TZ', tz);
    apiFetch.mockReset();
    apiFetch.mockResolvedValue(new Response('[]', { status: 200 }));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('asks for exactly the planned days of a week', async () => {
    await fetchPlannedForActivityGlance(new Date(2026, 6, 13), new Date(2026, 6, 19));
    expect(range()).toEqual(['2026-07-13T00:00:00.000Z', '2026-07-19T23:59:59.999Z']);
  });

  it('starts the upcoming window on the local today', async () => {
    vi.useFakeTimers({ now: new Date(2026, 6, 13, 22, 30) });
    await fetchUpcomingPlanned({ windowDays: 14 });
    expect(range()).toEqual(['2026-07-13T00:00:00.000Z', '2026-07-27T23:59:59.999Z']);
  });

  it('loads recorded workouts until the end of the last local day', async () => {
    await fetchWorkoutsForActivityGlance(new Date(2026, 6, 13), new Date(2026, 6, 19));
    expect(range()).toEqual([
      new Date(2026, 6, 13).toISOString(),
      new Date(2026, 6, 19, 23, 59, 59, 999).toISOString(),
    ]);
  });
});
