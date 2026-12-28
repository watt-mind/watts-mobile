import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { router } from 'expo-router';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  timeZone: undefined as string | undefined,
  params: {} as { id?: string },
  fetchRecoveryContext: vi.fn(),
  createJourneyEvent: vi.fn(),
  updateJourneyEvent: vi.fn(),
  deleteJourneyEvent: vi.fn(),
}));
const Nothing = vi.hoisted(() => () => null);

vi.mock('expo-router', async () => {
  const { useEffect } = await import('react');
  return {
    useFocusEffect: (fn: () => () => void) => useEffect(fn, [fn]),
    router: { push: vi.fn(), back: vi.fn() },
    Stack: { Screen: () => null },
    useLocalSearchParams: () => api.params,
  };
});
vi.mock('react-native-reanimated', async () => ({
  default: { View: (await import('react-native')).View },
  FadeInDown: { duration: () => undefined },
}));
vi.mock('@/src/components/AnimatedPressable', async () => ({
  AnimatedPressable: (await import('react-native')).Pressable,
}));
vi.mock('@/src/features/profile/useProfile', () => ({
  useAthleteProfileQuery: () => ({ data: { timezone: api.timeZone } }),
}));
vi.mock('@/src/features/recovery/api', () => api);
vi.mock('@/src/components/DateYmdField', () => ({ DateYmdField: Nothing }));
vi.mock('@/src/components/Skeleton', () => ({ ListSkeleton: Nothing }));
vi.mock('@/src/components/Spinner', () => ({ Spinner: Nothing }));

import RecoveryEventScreen from '@/app/(app)/recovery-event';
import RecoveryHistoryScreen from '@/app/(app)/recovery-history';

const event = {
  id: 'recovery:journey:e1',
  sourceRecordId: 'e1',
  kind: 'journey_event',
  sourceType: 'manual_event',
  label: 'Fatigue',
  description: 'Long week',
  severity: 6,
  startAt: '2026-06-20T08:00:00.000Z',
  endAt: '2026-06-20T08:00:00.000Z',
  editable: true,
  deletable: true,
  origin: 'Logged manually',
  category: 'FATIGUE',
  metadata: { eventType: 'SYMPTOM' },
};

async function show(element: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}>{element}</QueryClientProvider>);
  await act(() => vi.advanceTimersByTimeAsync(10));
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 6, 20, 12, 0));
  vi.clearAllMocks();
  api.params = {};
  api.timeZone = undefined;
  // Too old for the last 7 days.
  api.fetchRecoveryContext.mockImplementation(async (days: number) => (days > 7 ? [event] : []));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('lists an older event and opens it', async () => {
  await show(<RecoveryHistoryScreen />);
  fireEvent.click(screen.getByText('Fatigue · 6/10'));
  expect(JSON.stringify(vi.mocked(router.push).mock.calls[0])).toContain('e1');
});

it('edits an older event, and explains a time it can’t read', async () => {
  api.params = { id: 'e1' };
  await show(<RecoveryEventScreen />);
  fireEvent.change(screen.getByTestId('recovery-event-time'), { target: { value: 'morning' } });
  fireEvent.click(screen.getByText('Save changes'));
  expect(screen.getByText('Enter a time such as 7:30 or 19:30.')).toBeTruthy();
  expect(api.updateJourneyEvent).not.toHaveBeenCalled();

  api.fetchRecoveryContext.mockResolvedValue([{ ...event, severity: 9, description: 'New note' }]);
  fireEvent.change(screen.getByTestId('recovery-event-time'), { target: { value: '7:15' } });
  fireEvent.click(screen.getByText('Save changes'));
  await act(() => vi.advanceTimersByTimeAsync(10));
  expect(api.updateJourneyEvent).toHaveBeenCalledWith('e1', {
    timestamp: new Date(2026, 5, 20, 7, 15).toISOString(),
    category: 'FATIGUE',
    eventType: 'SYMPTOM',
    severity: 9,
  });
});

it('sends only an edited time when partial edits are supported', async () => {
  api.params = { id: 'e1' };
  api.fetchRecoveryContext.mockResolvedValue([{ ...event, supportsPartialEdit: true }]);
  await show(<RecoveryEventScreen />);
  fireEvent.change(screen.getByTestId('recovery-event-time'), { target: { value: '7:15' } });
  fireEvent.click(screen.getByText('Save changes'));
  await act(() => vi.advanceTimersByTimeAsync(10));
  expect(api.updateJourneyEvent).toHaveBeenCalledWith('e1', {
    timestamp: new Date(2026, 5, 20, 7, 15).toISOString(),
  });
});

it('shows and saves a changed symptom time in the profile zone', async () => {
  api.timeZone = 'Asia/Kathmandu';
  api.params = { id: 'e1' };
  api.fetchRecoveryContext.mockResolvedValue([{ ...event, supportsPartialEdit: true }]);
  await show(<RecoveryEventScreen />);
  const input = screen.getByTestId<HTMLInputElement>('recovery-event-time');
  expect(input.value).toBe('13:45');
  fireEvent.change(input, { target: { value: '13:15' } });
  fireEvent.click(screen.getByText('Save changes'));
  await act(() => vi.advanceTimersByTimeAsync(10));
  expect(api.updateJourneyEvent).toHaveBeenCalledWith('e1', {
    timestamp: '2026-06-20T07:30:00.000Z',
  });
});
