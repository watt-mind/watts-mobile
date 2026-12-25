import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  profile: { current: undefined as unknown },
  patchMetrics: vi.fn(),
  createMeasurement: vi.fn(),
  saveCheckin: vi.fn(),
  fetchHealthPrefill: vi.fn(),
  fetchTodayDailyCheckin: vi.fn(),
  generateDailyCheckin: vi.fn(),
  submitDailyCheckinAnswers: vi.fn(),
}));
const Nothing = vi.hoisted(() => () => null);

vi.mock('react-native', async (original) => ({
  ...(await original<typeof import('react-native')>()),
  Modal: ({ visible, children }: { visible: boolean; children: ReactNode }) =>
    visible ? children : null,
}));
vi.mock('expo-router', () => ({
  router: { push: vi.fn(), back: vi.fn() },
  Stack: { Screen: () => null },
}));
vi.mock('@/src/auth/AuthContext', () => ({
  useAuth: () => ({ instanceUrl: 'https://coachwatts.com', user: null }),
}));
vi.mock('@/src/features/account/openInstanceWeb', () => ({ openInstanceWeb: vi.fn() }));
vi.mock('@/src/features/profile/useProfile', () => ({
  ATHLETE_PROFILE_KEY: ['profile'],
  useAthleteProfileQuery: () => ({ data: api.profile.current, refetch: vi.fn() }),
  usePatchAthleteMetrics: () => ({ mutateAsync: api.patchMetrics }),
}));
vi.mock('@/src/features/profile/AthleteProfileOverview', () => ({
  AthleteProfileOverview: Nothing,
}));
vi.mock('@/src/features/goals/GoalsLiteSection', () => ({ GoalsLiteSection: Nothing }));
vi.mock('@/src/features/measurements/MeasurementsSection', () => ({
  MeasurementsSection: Nothing,
}));
vi.mock('@/src/features/measurements/useMeasurements', () => ({
  useCreateBodyMeasurement: () => ({ mutateAsync: api.createMeasurement }),
}));
vi.mock('@/src/features/log/useLog', () => ({
  useSaveWellnessCheckin: () => ({ mutateAsync: api.saveCheckin }),
}));
vi.mock('@/src/features/log/healthPrefill', () => ({
  fetchHealthPrefill: api.fetchHealthPrefill,
}));
vi.mock('@/src/features/log/dailyCheckinApi', () => api);
vi.mock('@/src/features/today/useToday', () => ({ useTodayQuery: () => ({ refetch: vi.fn() }) }));
vi.mock('@/src/features/subscriptions/QuotaLimitCard', () => ({ QuotaLimitCard: Nothing }));
vi.mock('@/src/components/Skeleton', () => ({ Skeleton: Nothing, DetailSkeleton: Nothing }));
vi.mock('@/src/components/Spinner', () => ({ Spinner: Nothing }));

import AthleteScreen from '@/app/(app)/athlete';
import DailyCheckinScreen from '@/app/(app)/daily-checkin';
import { WellnessCheckinSheet } from '@/src/features/log/WellnessCheckinSheet';
import { emptyLogForm } from '@/src/features/log/mapLogForm';
import { MeasurementSheet } from '@/src/features/measurements/MeasurementSheet';

const profile = {
  weight: 70,
  ftp: 250,
  maxHr: 190,
  lthr: 170,
  weightUnits: 'Kilograms',
  distanceUnits: 'Kilometers',
};

function show(element: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrap = (child: ReactElement) => (
    <QueryClientProvider client={client}>{child}</QueryClientProvider>
  );
  const view = render(wrap(element));
  return { update: (next: ReactElement) => view.rerender(wrap(next)) };
}
const field = (label: RegExp) => screen.getByLabelText<HTMLInputElement>(label);
const type = (label: RegExp, value: string) =>
  fireEvent.change(field(label), { target: { value } });
const press = (label: string | RegExp) => fireEvent.click(screen.getAllByText(label).at(-1)!);

beforeEach(() => {
  api.profile.current = profile;
  api.saveCheckin.mockResolvedValue({ queuedOffline: false });
  api.createMeasurement.mockResolvedValue({});
  api.patchMetrics.mockResolvedValue(profile);
});

describe('athlete metrics', () => {
  it('keeps a typed value when the profile loads again, and sends only that one', async () => {
    const { update } = show(<AthleteScreen />);
    fireEvent.click(screen.getByLabelText('Show edit metrics'));
    type(/^FTP/, '265');
    api.profile.current = { ...profile, maxHr: 188 };
    update(<AthleteScreen />);
    expect(field(/^FTP/).value).toBe('265');
    expect(field(/^Max HR/).value).toBe('188');

    press(/^Save/);
    await waitFor(() => expect(api.patchMetrics).toHaveBeenCalledWith({ ftp: 265 }));
  });

  it('restates a typed weight when the unit changes', () => {
    const { update } = show(<AthleteScreen />);
    fireEvent.click(screen.getByLabelText('Show edit metrics'));
    type(/^Weight/, '80');
    api.profile.current = { ...profile, weightUnits: 'Pounds' };
    update(<AthleteScreen />);
    expect(Number(field(/^Weight/).value)).toBeCloseTo(176.4, 0);
  });
});

describe('measurement', () => {
  it('saves a value in the unit it was typed in when the profile arrives later', async () => {
    api.profile.current = undefined;
    const { update } = show(<MeasurementSheet visible onClose={vi.fn()} />);
    press('Weight');
    type(/^Value/, '72');
    api.profile.current = { ...profile, weightUnits: 'Pounds' };
    update(<MeasurementSheet visible onClose={vi.fn()} />);
    expect(field(/^Value \(kg\)/).value).toBe('72');

    press('Save Measurement');
    await waitFor(() =>
      expect(api.createMeasurement).toHaveBeenCalledWith(
        expect.objectContaining({ metricKey: 'weight', value: 72, unit: 'kg' }),
      ),
    );
  });
});

describe('measurement form', () => {
  it('stays open when an earlier one is saved late', async () => {
    const save = Promise.withResolvers<unknown>();
    api.createMeasurement.mockReturnValue(save.promise);
    const onClose = vi.fn();
    const { update } = show(<MeasurementSheet visible onClose={onClose} />);
    press('Weight');
    type(/^Value/, '72');
    press('Save Measurement');
    update(<MeasurementSheet visible={false} onClose={onClose} />);
    update(<MeasurementSheet visible onClose={onClose} />);
    await act(async () => save.resolve({}));
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('wellness check-in', () => {
  const sheet = (props: Partial<Parameters<typeof WellnessCheckinSheet>[0]> = {}) => (
    <WellnessCheckinSheet visible onClose={vi.fn()} weightUnits="Kilograms" {...props} />
  );

  it('fills in a Health weight in the unit the form has by then', async () => {
    let finish!: (prefill: unknown) => void;
    api.fetchHealthPrefill.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const { update } = show(sheet());
    press(/Health/);
    update(sheet({ weightUnits: 'Pounds', weightUnitLabel: 'lbs' }));
    await act(async () => finish({ weightKg: '70', source: 'healthkit' }));
    expect(Number(field(/^Weight/).value)).toBeCloseTo(154.3, 0);
  });

  it('does not fill a form that was opened after the Health read began', async () => {
    let finish!: (prefill: unknown) => void;
    api.fetchHealthPrefill.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const { update } = show(sheet());
    press(/Health/);
    update(sheet({ visible: false }));
    update(sheet());
    await act(async () => finish({ weightKg: '70', source: 'healthkit' }));
    expect(field(/^Weight/).value).toBe('');
  });

  it.each([
    ['saved', (end: PromiseWithResolvers<unknown>) => end.resolve({ queuedOffline: false })],
    ['failed', (end: PromiseWithResolvers<unknown>) => end.reject(new Error('Save failed'))],
  ])('leaves a form alone that was opened before the last one %s', async (_, finish) => {
    const save = Promise.withResolvers<unknown>();
    api.saveCheckin.mockReturnValue(save.promise);
    const onClose = vi.fn();
    const { update } = show(sheet({ onClose }));
    type(/^Weight/, '72');
    press(/^Save/);
    await waitFor(() => expect(api.saveCheckin).toHaveBeenCalled());
    update(sheet({ onClose, visible: false }));
    update(sheet({ onClose }));
    type(/^Weight/, '75');
    await act(async () => finish(save));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByText('Save failed')).toBeNull();
    expect(field(/^Weight/).value).toBe('75');
  });

  it('clears a saved weight', async () => {
    show(sheet({ initialValues: { ...emptyLogForm(), weight: '70' } }));
    // Weight is the last field with an Adjust button.
    press('Adjust');
    type(/^Weight/, '');
    press(/^Save/);
    await waitFor(() =>
      expect(api.saveCheckin).toHaveBeenCalledWith({
        date: expect.any(String),
        weight: null,
      }),
    );
  });
});

describe('coach check-in', () => {
  const ready = {
    id: 'c1',
    status: 'COMPLETED',
    questions: [{ id: 'q1', text: 'Slept well?', answer: 'YES' }],
    userNotes: 'Sore calves',
  };

  it('waits for the questions when the server only accepted the request', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      api.fetchTodayDailyCheckin.mockResolvedValue(null);
      api.generateDailyCheckin.mockResolvedValue({ success: true, jobId: 'j1' });
      show(<DailyCheckinScreen />);
      await screen.findByTestId('daily-checkin-generating');
      expect(api.generateDailyCheckin).toHaveBeenCalledOnce();

      api.fetchTodayDailyCheckin.mockResolvedValue(ready);
      await act(() => vi.advanceTimersByTimeAsync(3000));
      await screen.findByText('Slept well?');
      expect(api.generateDailyCheckin).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it('asks for new questions on the next day', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date(2026, 6, 20, 23, 59, 0) });
    try {
      api.fetchTodayDailyCheckin.mockResolvedValueOnce(ready).mockResolvedValue(null);
      api.generateDailyCheckin.mockResolvedValue({});
      show(<DailyCheckinScreen />);
      await screen.findByText('Slept well?');
      await act(() => vi.advanceTimersByTimeAsync(2 * 60 * 1000));
      await waitFor(() => expect(api.generateDailyCheckin).toHaveBeenCalledOnce());
      expect(screen.queryByText('Slept well?')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('sends an emptied note', async () => {
    api.fetchTodayDailyCheckin.mockResolvedValue(ready);
    api.submitDailyCheckinAnswers.mockResolvedValue(ready);
    show(<DailyCheckinScreen />);
    fireEvent.change(await screen.findByTestId('daily-checkin-notes'), { target: { value: '' } });
    press('Submit Check-In');
    await waitFor(() =>
      expect(api.submitDailyCheckinAnswers).toHaveBeenCalledWith('c1', { q1: 'YES' }, ''),
    );
  });
});
