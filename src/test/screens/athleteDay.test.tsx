import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { FuelStateDecisionLink } from '@/src/features/nutrition/FuelStateDecisionLink';
import { HydrationQuickAddSheet } from '@/src/features/nutrition/HydrationQuickAddSheet';
import { ComingUpStrip } from '@/src/features/today/coming-up-strip';

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock('@/src/api/client', () => ({ apiFetch }));
vi.mock('expo-router', () => ({ router: {} }));

/** The phone is a day ahead of the profile. */
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date('2026-03-11T11:00:00Z'));
  apiFetch.mockReset();
  apiFetch.mockImplementation(async (path: string) => ({
    ok: true,
    json: async () =>
      path.includes('planned-workouts')
        ? [{ id: 'ride', title: 'Evening ride', type: 'Ride', date: '2026-03-10T00:00:00.000Z' }]
        : {},
  }));
});
afterEach(() => vi.useRealTimers());

function show(ui: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  client.setQueryData(['profile', 'athlete'], {
    timezone: 'Etc/GMT+12',
    nutritionTrackingEnabled: true,
  });
  render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

it('adds water to the day of the profile', async () => {
  show(<HydrationQuickAddSheet visible onClose={() => {}} />);
  fireEvent.click((await screen.findAllByText(/ml|oz/i))[0]!);
  await waitFor(() =>
    expect(apiFetch.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(true),
  );
  const [, init] = apiFetch.mock.calls.find(([, init]) => init?.method === 'POST')!;
  expect(JSON.parse(init.body).date).toBe('2026-03-10');
});

it('lists what is left of the day of the profile', async () => {
  show(<ComingUpStrip />);
  expect(await screen.findByText('Evening ride')).toBeTruthy();
});

it('asks for the fuel state of the day of the profile', async () => {
  show(<FuelStateDecisionLink />);
  await waitFor(() => expect(apiFetch).toHaveBeenCalled());
  expect(apiFetch.mock.calls[0]![0]).toContain('2026-03-10');
});
