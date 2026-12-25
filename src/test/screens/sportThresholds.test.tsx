import { QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock('@/src/api/client', () => ({ apiFetch }));
vi.mock('@/src/components/Skeleton', () => ({ DetailSkeleton: () => null }));
vi.mock('expo-router', () => ({
  Stack: { Screen: () => null },
  router: {},
  useLocalSearchParams: () => ({ id: 'run' }),
}));
vi.mock('@/src/auth/AuthContext', () => ({ useAuth: () => ({ instanceUrl: null }) }));
vi.mock('@/src/features/account/openInstanceWeb', () => ({ openInstanceWeb: vi.fn() }));
vi.mock('@/src/hooks/useKeyboardOverlap', () => ({
  useKeyboardOverlap: () => ({ containerRef: { current: null }, overlap: 0 }),
}));

import SportProfileEditorScreen from '@/app/(app)/sports/[id]';
import { usePatchAthleteMetrics } from '@/src/features/profile/useProfile';
import { parseSportProfilesFromProfileResponse } from '@/src/features/sports/mapSports';
import { SPORT_PROFILES_KEY } from '@/src/features/sports/useSports';
import { createAppQueryClient } from '@/src/query/queryClient';

const run = { id: 'run', name: 'Run', types: ['Run'], ftp: 250, lthr: 165, maxHr: 185 };
let onServer: Record<string, unknown>;
let sent: Record<string, unknown>[];

beforeEach(() => {
  onServer = { ...run };
  sent = [];
  apiFetch.mockImplementation(async (_path: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') {
      const body = JSON.parse(String(init.body)) as { sportSettings?: Record<string, unknown>[] };
      if (body.sportSettings) {
        sent.push(body.sportSettings[0]!);
        onServer = { ...onServer, ...body.sportSettings[0] };
      }
    }
    return new Response(JSON.stringify({ profile: { sportSettings: [onServer] } }));
  });
});

function clientWithCache() {
  const client = createAppQueryClient();
  client.setQueryData(
    SPORT_PROFILES_KEY,
    parseSportProfilesFromProfileResponse({ sportSettings: [run] }),
  );
  return client;
}

const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label);

it('changes only the edited threshold when the others are newer on the server', async () => {
  const client = clientWithCache();
  render(
    <QueryClientProvider client={client}>
      <SportProfileEditorScreen />
    </QueryClientProvider>,
  );
  onServer = { ...run, ftp: 280, powerZones: [{ min: 1, max: 2 }] };
  fireEvent.change(field('Max HR (bpm)'), { target: { value: '190' } });
  fireEvent.click(screen.getByText('Save thresholds'));

  expect(await screen.findByText('Thresholds saved.')).toBeTruthy();
  expect(sent[0]).toMatchObject({ ftp: 280, maxHr: 190, powerZones: [{ min: 1, max: 2 }] });
  expect(field('FTP (W)').value).toBe('280');
});

it('shows newer thresholds next to an edited one', async () => {
  const client = clientWithCache();
  render(
    <QueryClientProvider client={client}>
      <SportProfileEditorScreen />
    </QueryClientProvider>,
  );
  fireEvent.change(field('Max HR (bpm)'), { target: { value: '190' } });
  onServer = { ...run, ftp: 280, maxHr: 186 };
  await act(() => client.invalidateQueries({ queryKey: SPORT_PROFILES_KEY }));
  await waitFor(() => expect(field('FTP (W)').value).toBe('280'));
  expect(field('Max HR (bpm)').value).toBe('190');
});

it('asks for the sport thresholds again after the metrics of the athlete changed', async () => {
  const client = clientWithCache();
  function SaveMetrics() {
    const save = usePatchAthleteMetrics();
    return <button onClick={() => save.mutate({ ftp: 260 })}>save</button>;
  }
  render(
    <QueryClientProvider client={client}>
      <SaveMetrics />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByText('save'));
  await waitFor(() => expect(client.getQueryState(SPORT_PROFILES_KEY)?.isInvalidated).toBe(true));
});
