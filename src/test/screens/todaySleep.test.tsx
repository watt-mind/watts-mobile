import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import { WellnessSection } from '@/src/features/today/wellness-section';

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock('@/src/api/client', () => ({ apiFetch }));
vi.mock('expo-router', () => ({ router: {} }));
vi.mock('@/src/features/wellness/WellnessOverviewSheet', () => ({
  WellnessOverviewSheet: () => null,
}));

it('dates the sleep reading separately from newer HRV and excludes it from its own baseline', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    vi.setSystemTime(new Date('2026-03-04T22:30:00Z'));
    const profile = {
      timezone: 'Asia/Tokyo',
      recentSleep: 8,
      recentSleepDate: '2026-03-04T00:00:00.000Z',
      latestWellnessDate: '2026-03-05T00:00:00.000Z',
      recentHRV: 50,
      hasCurrentDayWellness: true,
    };
    const history = [
      { date: '2026-03-03', hoursSlept: 6 },
      { date: '2026-03-04', hoursSlept: 8 },
      { date: '2026-03-05', hrv: 50 },
    ];
    apiFetch.mockImplementation(async (path: string) => ({
      ok: true,
      json: async () => (path.includes('dashboard') ? { profile } : history),
    }));
    render(
      <QueryClientProvider client={new QueryClient()}>
        <WellnessSection recoveryItems={[]} />
      </QueryClientProvider>,
    );
    expect(await screen.findByText('↑ 33%')).toBeTruthy();
    expect(screen.getByText('Sleep · Yesterday')).toBeTruthy();
  } finally {
    vi.useRealTimers();
  }
});
