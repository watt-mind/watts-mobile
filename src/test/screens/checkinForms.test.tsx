import { ApiError } from '@/src/api/errors';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { router } from 'expo-router';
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
vi.mock('@/src/features/measurements/useMeasurements', () => ({
  useCreateBodyMeasurement: () => ({ mutateAsync: api.createMeasurement }),
  useBodyMeasurementsQuery: () => ({ data: { latestByMetric: [] }, refetch: vi.fn() }),
  useSoftDeleteBodyMeasurement: () => ({ mutateAsync: vi.fn() }),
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
import { MeasurementsSection } from '@/src/features/measurements/MeasurementsSection';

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
  return { client, update: (next: ReactElement) => view.rerender(wrap(next)) };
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

  it.each([
    ['history', <MeasurementsSection key="history" />, 'Add measurement'],
    ['sheet', <MeasurementSheet key="sheet" visible onClose={vi.fn()} />, 'Save Measurement'],
  ])('keeps a value typed in the %s while the last one is saved', async (_, form, saveLabel) => {
    const save = Promise.withResolvers<unknown>();
    api.createMeasurement.mockReturnValue(save.promise);
    show(form);
    press('Weight');
    type(/^Value/, '72');
    press(saveLabel);
    type(/^Value/, '73');
    await act(async () => save.resolve({}));
    expect(field(/^Value/).value).toBe('73');
    expect(screen.queryByText('✓ Measurement Saved')).toBeNull();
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

  it('stays open for an edit made while the rest is saved', async () => {
    const save = Promise.withResolvers<unknown>();
    api.saveCheckin.mockReturnValueOnce(save.promise);
    const onClose = vi.fn();
    show(sheet({ onClose, initialValues: { ...emptyLogForm(), notes: 'Tired' } }));
    type(/^Weight/, '72');
    press(/^Save/);
    await waitFor(() => expect(api.saveCheckin).toHaveBeenCalledOnce());
    type(/^Weight/, '75');
    await act(async () => save.resolve({ queuedOffline: false }));
    expect(onClose).not.toHaveBeenCalled();
    expect(field(/^Weight/).value).toBe('75');

    press(/^Save/);
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(api.saveCheckin).toHaveBeenLastCalledWith(expect.objectContaining({ weight: 75 }));
  });

  it('saves an edit made while the offline notice shows', async () => {
    api.saveCheckin.mockResolvedValue({ queuedOffline: true });
    const onClose = vi.fn();
    show(sheet({ onClose }));
    type(/^Weight/, '72');
    press(/^Save/);
    await screen.findByTestId('wellness-checkin-saved');
    type(/^Weight/, '');
    expect(screen.queryByTestId('wellness-checkin-saved')).toBeNull();
    press(/^Save/);
    await waitFor(() =>
      expect(api.saveCheckin).toHaveBeenLastCalledWith({ date: expect.any(String), weight: null }),
    );
  });

  it('keeps the day it was opened for when it is saved after midnight', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 2, 10, 23, 59, 50) });
    try {
      api.saveCheckin.mockResolvedValue({ queuedOffline: false });
      show(sheet({ initialValues: { ...emptyLogForm(), notes: 'Tired' } }));
      type(/^Weight/, '71');
      vi.setSystemTime(new Date(2026, 2, 11, 0, 0, 30));
      press(/^Save/);
      await waitFor(() =>
        expect(api.saveCheckin).toHaveBeenLastCalledWith({ date: '2026-03-10', weight: 71 }),
      );
    } finally {
      vi.useRealTimers();
    }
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
  it('refetches the daily check-in when the profile day rolls over', async () => {
    vi.useFakeTimers();
    try {
      api.profile.current = { ...profile, timezone: 'Asia/Kathmandu' };
      vi.setSystemTime(new Date('2026-05-04T18:14:50Z'));
      api.fetchTodayDailyCheckin.mockResolvedValue(ready);
      const { client } = show(<DailyCheckinScreen />);
      await act(() => vi.advanceTimersByTimeAsync(31000));
      expect(client.getQueryData(['log', 'dailyCheckin', 'today', '2026-05-05'])).toEqual(ready);
    } finally {
      vi.useRealTimers();
    }
  });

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

  it('only loads again after a failed read', async () => {
    api.fetchTodayDailyCheckin.mockRejectedValueOnce(new Error('503')).mockResolvedValue(ready);
    show(<DailyCheckinScreen />);
    fireEvent.click(await screen.findByText('Try Again'));
    await screen.findByText('Slept well?');
    expect(api.generateDailyCheckin).not.toHaveBeenCalled();
  });

  it('shows questions that exist by now instead of replacing them', async () => {
    api.fetchTodayDailyCheckin.mockResolvedValueOnce(null).mockResolvedValue(ready);
    api.generateDailyCheckin.mockRejectedValueOnce(new Error('timeout'));
    show(<DailyCheckinScreen />);
    fireEvent.click(await screen.findByText('Try Again'));
    await screen.findByText('Slept well?');
    expect(api.generateDailyCheckin).toHaveBeenCalledOnce();
  });

  it('asks for new questions after a failed generation', async () => {
    api.fetchTodayDailyCheckin.mockResolvedValue(null);
    api.generateDailyCheckin.mockRejectedValueOnce(new Error('timeout')).mockResolvedValue({});
    show(<DailyCheckinScreen />);
    fireEvent.click(await screen.findByText('Try Again'));
    await waitFor(() => expect(api.generateDailyCheckin).toHaveBeenLastCalledWith(true));
  });

  it('goes back after a submit only while it is open', async () => {
    api.fetchTodayDailyCheckin.mockResolvedValue(ready);
    const submit = Promise.withResolvers<unknown>();
    api.submitDailyCheckinAnswers.mockReturnValueOnce(submit.promise).mockResolvedValue(ready);
    show(<DailyCheckinScreen />);
    await screen.findByText('Slept well?');
    press('Submit Check-In');
    await waitFor(() => expect(api.submitDailyCheckinAnswers).toHaveBeenCalledOnce());
    cleanup();
    await act(async () => submit.resolve(ready));
    expect(router.back).not.toHaveBeenCalled();

    show(<DailyCheckinScreen />);
    await screen.findByText('Slept well?');
    press('Submit Check-In');
    await waitFor(() => expect(router.back).toHaveBeenCalledOnce());
  });

  it('replaces changed questions and keeps matching answers', async () => {
    api.fetchTodayDailyCheckin.mockResolvedValue({
      ...ready,
      questions: [...ready.questions, { id: 'q2', text: 'Sore?', answer: 'NO' }],
    });
    api.submitDailyCheckinAnswers.mockRejectedValueOnce(
      new ApiError('changed', 409, {
        data: {
          questions: [
            { id: 'q1', text: 'Rested?' },
            { id: 'q2', text: 'Sore?' },
          ],
          status: 'COMPLETED',
        },
      }),
    );
    show(<DailyCheckinScreen />);
    await screen.findByText('Slept well?');
    press('Submit Check-In');
    await screen.findByText('Rested?');
    expect(screen.getByText(/The questions changed/)).toBeTruthy();
    expect(screen.queryByText('Slept well?')).toBeNull();
    expect((screen.getByTestId('daily-checkin-submit') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByTestId('daily-checkin-q1-no'));
    press('Submit Check-In');
    await waitFor(() =>
      expect(api.submitDailyCheckinAnswers).toHaveBeenLastCalledWith(
        'c1',
        { q1: 'NO', q2: 'NO' },
        undefined,
        { q1: 'Rested?', q2: 'Sore?' },
      ),
    );
  });
  it('sends an emptied note', async () => {
    api.fetchTodayDailyCheckin.mockResolvedValue(ready);
    api.submitDailyCheckinAnswers.mockResolvedValue(ready);
    show(<DailyCheckinScreen />);
    fireEvent.change(await screen.findByTestId('daily-checkin-notes'), { target: { value: '' } });
    press('Submit Check-In');
    await waitFor(() =>
      expect(api.submitDailyCheckinAnswers).toHaveBeenCalledWith('c1', { q1: 'YES' }, '', {
        q1: 'Slept well?',
      }),
    );
  });
});
