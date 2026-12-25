import { beforeEach, describe, expect, it, vi } from 'vitest';

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock('@/src/api/client', () => ({ apiFetch }));

import { CRITICAL_TIME_ZONES, withTimeZone } from '@/src/test/timezone';

import { bumpAuthSessionGeneration } from '@/src/auth/authSessionGeneration';

import { fetchTodayWellness, saveWellnessCheckin } from '../api';

const sent = () =>
  apiFetch.mock.calls.map(([path, init]) => [init.method, path, JSON.parse(init.body)]);

beforeEach(() => {
  apiFetch.mockReset();
  apiFetch.mockResolvedValue(new Response('[]'));
});

describe('fetchTodayWellness', () => {
  it.each(CRITICAL_TIME_ZONES)('asks for the whole of today in %s', (tz) => {
    withTimeZone(tz, () => {
      void fetchTodayWellness('2026-07-20');
      const query = new URL(apiFetch.mock.calls[0]![0], 'https://x').searchParams;
      expect(query.get('startDate')).toBe('2026-07-20T00:00:00.000Z');
      expect(query.get('endDate')).toBe('2026-07-20T23:59:59.999Z');
    });
  });
});

describe('saveWellnessCheckin', () => {
  it('sends values as an upload and cleared values as an edit of the day', async () => {
    await saveWellnessCheckin({ date: '2026-07-20', mood: 4, sleepHours: null });
    expect(sent()).toEqual([
      ['POST', '/api/wellness', { date: '2026-07-20', mood: 4 }],
      ['PATCH', '/api/wellness/2026-07-20', { sleepHours: null, sleepSecs: null }],
    ]);
  });

  it('does not clear anything after the account changed during the upload', async () => {
    apiFetch.mockImplementation(async () => {
      bumpAuthSessionGeneration();
      return new Response('{}');
    });
    await expect(
      saveWellnessCheckin({ date: '2026-07-20', mood: 4, weight: null }),
    ).rejects.toThrow();
    expect(sent().map(([method]) => method)).toEqual(['POST']);
  });

  it('accepts that a day without data has nothing to clear', async () => {
    apiFetch.mockResolvedValue(new Response('', { status: 404 }));
    await saveWellnessCheckin({ date: '2026-07-20', weight: null });
    expect(sent()).toEqual([['PATCH', '/api/wellness/2026-07-20', { weight: null }]]);
  });
});
