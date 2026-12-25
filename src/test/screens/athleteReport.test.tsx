import { QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock('@/src/api/client', () => ({ apiFetch }));
vi.mock('@/src/components/Skeleton', () => ({ Skeleton: () => null }));
vi.mock('@/src/components/Spinner', () => ({ Spinner: () => null }));
vi.mock('@/src/features/profile/ActivityGlanceStrip', () => ({ ActivityGlanceStrip: () => null }));
vi.mock('@/src/features/profile/AthleteReportSheet', () => ({ AthleteReportSheet: () => null }));
vi.mock('@/src/features/subscriptions/QuotaLimitCard', () => ({ QuotaLimitCard: () => null }));

import { AthleteProfileOverview } from '@/src/features/profile/AthleteProfileOverview';
import { parseAthleteProfile } from '@/src/features/profile/mapProfile';
import { createAppQueryClient } from '@/src/query/queryClient';

afterEach(() => {
  vi.useRealTimers();
});

it('shows a report that was still being written when the screen opened', async () => {
  vi.useFakeTimers();
  let report: object = { id: 'r', status: 'PROCESSING' };
  apiFetch.mockImplementation(async () => new Response(JSON.stringify([report])));
  render(
    <QueryClientProvider client={createAppQueryClient()}>
      <AthleteProfileOverview
        profile={parseAthleteProfile({ name: 'Ada' })}
        onOpenWebReport={() => {}}
        onReauth={() => {}}
      />
    </QueryClientProvider>,
  );
  await act(() => vi.advanceTimersByTimeAsync(100));
  expect(screen.getByText('Generating your athlete profile…')).toBeTruthy();

  report = { id: 'r', status: 'COMPLETED', analysisJson: { executive_summary: 'Strong base' } };
  await act(() => vi.advanceTimersByTimeAsync(15_000));
  expect(screen.getByText('Strong base')).toBeTruthy();
});

it('opens a finished report that has no summary', async () => {
  const report = {
    id: 'r',
    status: 'COMPLETED',
    analysisJson: { athlete_scores: { current_fitness: { score: 7 } } },
  };
  apiFetch.mockImplementation(async () => new Response(JSON.stringify([report])));
  render(
    <QueryClientProvider client={createAppQueryClient()}>
      <AthleteProfileOverview
        profile={parseAthleteProfile({ name: 'Ada' })}
        onOpenWebReport={() => {}}
        onReauth={() => {}}
      />
    </QueryClientProvider>,
  );
  expect(await screen.findByText('View report')).toBeTruthy();
});
