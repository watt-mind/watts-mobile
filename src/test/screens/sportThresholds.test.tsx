import { onlineManager, QueryClientProvider } from '@tanstack/react-query';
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
import {
  ATHLETE_PROFILE_KEY,
  useAthleteProfileQuery,
  usePatchAthleteMetrics,
} from '@/src/features/profile/useProfile';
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

it('counts as saved although the connection drops right after it', async () => {
  const client = clientWithCache();
  client.setQueryData(ATHLETE_PROFILE_KEY, { ftp: 250 });
  function SaveMetrics() {
    useAthleteProfileQuery();
    const save = usePatchAthleteMetrics();
    return <button onClick={() => save.mutate({ ftp: 260 })}>{save.status}</button>;
  }
  const answers = apiFetch.getMockImplementation()!;
  apiFetch.mockImplementation(async (path: string, init?: RequestInit) => {
    if (init?.method !== 'PATCH') throw new TypeError('Network request failed');
    const response = await answers(path, init);
    onlineManager.setOnline(false);
    return response;
  });
  try {
    render(
      <QueryClientProvider client={client}>
        <SaveMetrics />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByText('idle'));
    expect(await screen.findByText('success')).toBeTruthy();
  } finally {
    onlineManager.setOnline(true);
  }
});

it('says at the field what is possible and sends nothing', () => {
  render(
    <QueryClientProvider client={clientWithCache()}>
      <SportProfileEditorScreen />
    </QueryClientProvider>,
  );
  fireEvent.change(field('LTHR (bpm)'), { target: { value: '190' } });
  fireEvent.click(screen.getByText('Save thresholds'));
  expect(screen.getByText("LTHR can't be higher than max HR.")).toBeTruthy();
  fireEvent.change(field('LTHR (bpm)'), { target: { value: '170' } });
  expect(screen.queryByText("LTHR can't be higher than max HR.")).toBeNull();
  expect(sent).toEqual([]);
});

it('lets a runner re-enter a cleared pace', async () => {
  const client = createAppQueryClient();
  onServer = { ...run, thresholdPace: 4 };
  render(
    <QueryClientProvider client={client}>
      <SportProfileEditorScreen />
    </QueryClientProvider>,
  );
  fireEvent.change(await screen.findByLabelText(/Threshold pace/), { target: { value: '' } });
  fireEvent.click(screen.getByText('Save thresholds'));
  await screen.findByText('Thresholds saved.');
  expect(sent[0]?.thresholdPace).toBeNull();
  expect(field('Threshold pace (min/km)').value).toBe('');
});
