import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '@/src/api/errors';
import type { PlannedListItem } from '@/src/features/activity/types';
import type { PlanAdjustAction } from '@/src/features/plans/PlanAdjustSheet';
import type { ActivePlanShell, PlanWeekShell } from '@/src/features/plans/types';
import { localDateYmd } from '@/src/lib/date';

const { apiFetch, showActionSheet } = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  showActionSheet: vi.fn(),
}));
const Nothing = vi.hoisted(() => () => null);

vi.mock('@/src/api/client', () => ({ apiFetch }));
vi.mock('expo-router', () => ({ router: { push: vi.fn() }, useFocusEffect: vi.fn() }));
vi.mock('@/src/components/ActionSheet', () => ({ showActionSheet }));
vi.mock('@/src/components/AnimatedPressable', async () => {
  const { Pressable } = await import('react-native');
  return { AnimatedPressable: Pressable };
});
vi.mock('@/src/components/BottomSheet', () => ({
  BottomSheet: ({ visible, children }: { visible: boolean; children: ReactNode }) =>
    visible ? children : null,
}));
vi.mock('@/src/components/Skeleton', () => ({ Skeleton: Nothing }));
vi.mock('@/src/components/SportIcon', () => ({ SportIcon: Nothing }));
vi.mock('@/src/features/activity/charts/StructureProfile', () => ({ StructureProfile: Nothing }));
vi.mock('@/src/features/nutrition/useNutrition', () => ({ useNutritionPlanQuery: () => ({}) }));
vi.mock('@/src/features/profile/useProfile', () => ({ useAthleteProfileQuery: () => ({}) }));
vi.mock('@/src/features/plans/PlanAdjustSheet', async () => {
  const { Text } = await import('react-native');
  return {
    PlanAdjustSheet: ({ thisWeek }: { thisWeek: PlanAdjustAction[] }) =>
      thisWeek.map(({ id, label, onPress }) => (
        <Text key={id} onPress={onPress}>
          {label}
        </Text>
      )),
  };
});
vi.mock('@/src/features/plans/PlanSessionEditorSheet', () => ({ PlanSessionEditorSheet: Nothing }));
vi.mock('@/src/features/plans/SeasonTimeline', () => ({
  SeasonTimeline: Nothing,
  WeekTargetStats: Nothing,
}));

import { PlanTrainingSegment } from '@/src/features/plans/PlanTrainingSegment';

function dayFromToday(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return localDateYmd(date);
}

function week(id: string, from: number, explanation: string): PlanWeekShell {
  return {
    id,
    blockId: 'b1',
    weekNumber: 1,
    startDateKey: dayFromToday(from),
    endDateKey: dayFromToday(from + 6),
    focusLabel: null,
    volumeTargetMinutes: null,
    tssTarget: null,
    isRecovery: false,
    explanation,
  };
}

const thisWeek = week('w2', 0, 'Second week');
const shell: ActivePlanShell = {
  id: 'plan-1',
  title: 'Spring',
  strategy: null,
  startDateKey: dayFromToday(-7),
  targetDateKey: null,
  currentPhaseLabel: null,
  coachNotes: null,
  blocks: [],
  weeks: [week('w1', -7, 'First week'), thisWeek],
  currentWeek: thisWeek,
  provisionalHint: false,
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const session = (row: object) => ({
  id: 's1',
  title: 'Long ride',
  type: 'Ride',
  date: `${dayFromToday(1)}T00:00:00.000Z`,
  ...row,
});

let sessions: () => Response;

function renderPlan(plan = shell) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <PlanTrainingSegment shell={plan} loading={false} error={null} onRetry={vi.fn()} />
    </QueryClientProvider>,
  );
}

const calls = (method: string) =>
  apiFetch.mock.calls
    .filter(([, init]) => init?.method === method)
    .map(([path, init]) => [path, init.body && JSON.parse(init.body)]);

beforeEach(() => {
  showActionSheet.mockReset();
  apiFetch.mockReset();
  apiFetch.mockImplementation(async (path: string, init?: { method?: string }) => {
    if (init?.method) return json({});
    return path.startsWith('/api/planned-workouts') ? sessions() : json([]);
  });
});

describe('the training plan', () => {
  it('opens on the current week', async () => {
    sessions = () => json([]);
    renderPlan();
    expect(screen.getByText('Second week')).toBeTruthy();
    await screen.findByTestId('plan-week-empty');
  });

  it('changes the targets of a week, but does not pretend to remove them', async () => {
    sessions = () => json([]);
    const tuned = { ...thisWeek, focusLabel: 'Base', volumeTargetMinutes: 300, tssTarget: 250 };
    renderPlan({ ...shell, weeks: [tuned], currentWeek: tuned });
    fireEvent.click(screen.getByText('Tune this week'));
    const type = (label: string, value: string) =>
      fireEvent.change(screen.getByLabelText(label), { target: { value } });

    type('Focus', '');
    type('TSS target', '');
    fireEvent.click(screen.getByText('Save'));
    expect(screen.getByText('Enter valid numbers for volume and TSS.')).toBeTruthy();
    expect(calls('PATCH')).toEqual([]);

    type('TSS target', '200');
    fireEvent.click(screen.getByText('Save'));
    await waitFor(() =>
      expect(calls('PATCH')).toEqual([['/api/plans/weeks/w2', { focusLabel: '', tssTarget: 200 }]]),
    );
  });

  it('keeps an untouched focus and refuses targets that no week can hold', async () => {
    sessions = () => json([]);
    const tuned = {
      ...thisWeek,
      focusLabel: 'SWEET_SPOT',
      volumeTargetMinutes: 300,
      tssTarget: 250,
    };
    renderPlan({ ...shell, weeks: [tuned], currentWeek: tuned });
    fireEvent.click(screen.getByText('Tune this week'));
    expect(screen.getByLabelText<HTMLInputElement>('Focus').value).toBe('Sweet spot');

    const target = screen.getByLabelText('TSS target');
    fireEvent.change(target, { target: { value: '999999' } });
    fireEvent.click(screen.getByText('Save'));
    expect(screen.getByText(/at most 10080 minutes and 10000 TSS/)).toBeTruthy();
    expect(calls('PATCH')).toEqual([]);

    fireEvent.change(target, { target: { value: '300' } });
    fireEvent.click(screen.getByText('Save'));
    await waitFor(() =>
      expect(calls('PATCH')).toEqual([['/api/plans/weeks/w2', { tssTarget: 300 }]]),
    );
  });

  it.each([
    ['Focus', 'Sweet spot', { focusLabel: 'Sweet spot' }],
    ['Volume (minutes)', '400', { volumeTargetMinutes: 400 }],
  ])('saves a changed %s next to a stored target above the limit', async (label, value, sent) => {
    sessions = () => json([]);
    const tooHigh = { ...thisWeek, volumeTargetMinutes: 300, tssTarget: 20_000 };
    renderPlan({ ...shell, weeks: [tooHigh], currentWeek: tooHigh });
    fireEvent.click(screen.getByText('Tune this week'));
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
    fireEvent.click(screen.getByText('Save'));
    await waitFor(() => expect(calls('PATCH')).toEqual([['/api/plans/weeks/w2', sent]]));
  });

  it('lets the server scale its current TSS when only volume changes', async () => {
    sessions = () => json([]);
    const tuned = { ...thisWeek, volumeTargetMinutes: 300, tssTarget: 250 };
    renderPlan({ ...shell, weeks: [tuned], currentWeek: tuned });
    fireEvent.click(screen.getByText('Tune this week'));
    fireEvent.change(screen.getByLabelText('Volume (minutes)'), { target: { value: '400' } });
    fireEvent.click(screen.getByText('Save'));
    await waitFor(() =>
      expect(calls('PATCH')).toEqual([['/api/plans/weeks/w2', { volumeTargetMinutes: 400 }]]),
    );
  });

  it('offers a retry, not an empty week, when the sessions do not load', async () => {
    sessions = () => json({}, 503);
    renderPlan();
    await screen.findByTestId('plan-week-error');
    expect(screen.queryByTestId('plan-week-empty')).toBeNull();

    sessions = () => json([session({})]);
    fireEvent.click(screen.getByText('Retry'));
    await screen.findByText('Long ride');
  });

  it('offers no generation for a session that has any structure', async () => {
    const oneStep = { steps: [{ durationSeconds: 3600 }] };
    sessions = () => json([session({ structuredWorkout: oneStep })]);
    renderPlan();
    await screen.findByText('Long ride');
    expect(screen.queryByText(/Generate structures \(/)).toBeNull();
  });

  it('leaves finished and skipped sessions out of the generation for the week', async () => {
    sessions = () =>
      json([
        session({ id: 'done', completed: true, completionStatus: 'COMPLETED' }),
        session({ id: 'skipped', completionStatus: 'SKIPPED' }),
        session({ id: 'memo', type: 'Note' }),
        session({ id: 'travel', type: 'Other', category: 'Note' }),
        session({ id: 'open', completionStatus: 'PENDING' }),
      ]);
    renderPlan();
    fireEvent.click(await screen.findByText('Generate structures (1)'));
    await waitFor(() =>
      expect(calls('POST')).toEqual([['/api/workouts/planned/open/generate-structure', undefined]]),
    );
  });

  describe('undoing a move of a skipped session', () => {
    const labels = () =>
      (showActionSheet.mock.calls[0]![0].options as { label: string; onPress?: () => void }[]).find(
        (option) => option.label === 'Move',
      )!;

    async function move() {
      sessions = () => json([session({ completionStatus: 'SKIPPED' } as Partial<PlannedListItem>)]);
      renderPlan();
      await screen.findByText('Long ride');
      fireEvent.click(screen.getByLabelText('Session actions'));
      act(() => labels().onPress?.());
      fireEvent.click(screen.getAllByRole('radio')[3]!);
      fireEvent.click(screen.getByText('Move'));
      return screen.findByText('Undo');
    }

    it('skips it again', async () => {
      fireEvent.click(await move());
      await waitFor(() =>
        expect(calls('POST')).toContainEqual([
          '/api/planned-workouts/s1/skip',
          { sourceDate: dayFromToday(1) },
        ]),
      );
      expect(calls('PATCH').at(-1)).toEqual([
        '/api/planned-workouts/s1',
        { date: dayFromToday(1), sourceDate: calls('PATCH')[0]![1].date },
      ]);
    });

    it('does not reapply a skip over a newer web schedule', async () => {
      const undo = await move();
      apiFetch.mockResolvedValueOnce(new Response('{}', { status: 409 }));
      fireEvent.click(undo);
      await waitFor(() => expect(calls('PATCH')).toHaveLength(2));
      expect(calls('PATCH')[1]![1].sourceDate).toBe(calls('PATCH')[0]![1].date);
      expect(calls('POST')).toEqual([]);
    });

    it('still skips it when the answer to the move back is lost', async () => {
      const undo = await move();
      const answer = apiFetch.getMockImplementation()!;
      apiFetch.mockImplementation(async (path: string, init?: { method?: string }) => {
        if (init?.method === 'PATCH') throw new TypeError('Network request failed');
        if (path === '/api/planned-workouts/s1') return json(session({}));
        return answer(path, init);
      });
      fireEvent.click(undo);
      await waitFor(() =>
        expect(calls('POST')).toContainEqual([
          '/api/planned-workouts/s1/skip',
          { sourceDate: dayFromToday(1) },
        ]),
      );
    });

    it('can be repeated when only the skip fails', async () => {
      const undo = await move();
      const answer = apiFetch.getMockImplementation()!;
      apiFetch.mockImplementation(async (path: string, init?: { method?: string }) => {
        if (path.endsWith('/skip')) throw new ApiError('', 503);
        return answer(path, init);
      });
      fireEvent.click(undo);
      await screen.findByText('Server error (503) — try again shortly');
      expect(screen.getByText('Undo')).toBeTruthy();
    });
  });
});

it('explains a week off before clearing both targets', async () => {
  sessions = () => json([]);
  const week = { ...thisWeek, volumeTargetMinutes: 300, tssTarget: 250 };
  renderPlan({ ...shell, weeks: [week], currentWeek: week });
  fireEvent.click(screen.getByText('Tune this week'));
  fireEvent.change(screen.getByLabelText('Volume (minutes)'), { target: { value: '0' } });
  expect(screen.getByText(/removes generated sessions/)).toBeTruthy();
  fireEvent.click(screen.getByText('Save'));
  await waitFor(() =>
    expect(calls('PATCH')[0]?.[1]).toMatchObject({ volumeTargetMinutes: 0, tssTarget: 0 }),
  );
});
