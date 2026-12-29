import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Alert } from 'react-native';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
const Nothing = vi.hoisted(() => () => null);
const goal = vi.hoisted(() => ({ id: 'g1', title: 'Spring race', planEndDateKey: null }));
const goals = vi.hoisted(() => ({ query: {} as Record<string, unknown>, refetch: vi.fn() }));

vi.mock('@/src/api/client', () => ({ apiFetch }));
vi.mock('expo-router', () => ({ useFocusEffect: vi.fn() }));
vi.mock('@/src/components/AnimatedPressable', async () => {
  const { Pressable } = await import('react-native');
  return { AnimatedPressable: Pressable };
});
vi.mock('@/src/components/Skeleton', () => ({ Skeleton: Nothing }));
vi.mock('@/src/components/SportIcon', () => ({ SportIcon: Nothing }));
vi.mock('@/src/features/plans/StrategySparkline', () => ({ StrategySparkline: Nothing }));
vi.mock('@/src/features/goals/useGoals', () => ({
  useGoalsQuery: () => ({ ...goals.query, refetch: goals.refetch }),
  usePrimaryGoalQuery: () => ({ data: goal }),
}));

import { PlanGeneratorPanel } from '@/src/features/plans/PlanGeneratorPanel';
import { localDateYmd } from '@/src/lib/date';

const json = (body: unknown) => new Response(JSON.stringify(body));
const writes = () =>
  apiFetch.mock.calls.filter(([, init]) => init?.method).map(([path]) => path as string);

/** Holds back the answer to one request until the test releases it. */
let hold: { path: string; method?: string; answer: Promise<Response> } | null;

const onActivated = vi.fn();

async function startGenerating() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PlanGeneratorPanel onActivated={onActivated} />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByTestId('plan-generator-continue-days'));
  await screen.findByTestId('plan-generator-day-1');
  for (const step of ['volume', 'sports', 'timeline', 'approach']) {
    fireEvent.click(screen.getByTestId(`plan-generator-continue-${step}`));
  }
}

const generate = () => fireEvent.click(screen.getByTestId('plan-generator-generate'));
const cancel = () => fireEvent.click(screen.getByTestId('plan-generator-cancel'));

beforeEach(() => {
  hold = null;
  goals.query = { data: [goal] };
  onActivated.mockReset();
  apiFetch.mockReset();
  apiFetch.mockImplementation(async (path: string, init?: { method?: string }) => {
    if (hold && path === hold.path && init?.method === hold.method) return hold.answer;
    if (path === '/api/plans/initialize') return json({ planId: 'plan-1', plan: { blocks: [] } });
    return json(init?.method ? {} : []);
  });
});

describe('generating a plan', () => {
  it('sends the start as a day and the length in weeks', async () => {
    await startGenerating();
    generate();
    await waitFor(() => expect(writes()).toContain('/api/plans/initialize'));
    const [, init] = apiFetch.mock.calls.find(([path]) => path === '/api/plans/initialize')!;
    expect(JSON.parse(init.body)).toMatchObject({ startDate: localDateYmd(), durationWeeks: 12 });
  });

  it.each([
    ['the schedule is loading', '/api/availability', undefined, []],
    ['the schedule is being saved', '/api/availability', 'POST', ['/api/availability']],
  ])('creates no plan after Cancel while %s', async (_, path, method, expected) => {
    await startGenerating();
    let release = (_response: Response) => {};
    hold = { path, method, answer: new Promise((resolve) => (release = resolve)) };
    const before = apiFetch.mock.calls.length;
    generate();
    await waitFor(() => expect(apiFetch.mock.calls.length).toBeGreaterThan(before));
    if (method) await waitFor(() => expect(writes()).toEqual(expected));
    cancel();
    await act(async () => release(json([])));
    expect(writes()).toEqual(expected);
  });

  const PLANS = '/api/plans/initialize';
  const PREVIEW = '/api/plans/generate-ai-week';
  const initialized = (planId: string, workouts: object[] = []) => ({
    planId,
    plan: {
      id: planId,
      blocks: [
        { id: `block-${planId}`, name: planId, weeks: [{ id: `week-${planId}`, workouts }] },
      ],
    },
  });
  const inits = () => writes().filter((path) => path === PLANS).length;

  /** Holds back the next request to `path`. */
  function holdBack(path: string) {
    let release = (_response: Response) => {};
    hold = { path, method: undefined, answer: new Promise((resolve) => (release = resolve)) };
    return (body: unknown) => act(async () => release(json(body)));
  }

  it('creates the next plan only after the cancelled one, and shows that one', async () => {
    await startGenerating();
    const answerFirst = holdBack(PLANS);
    hold!.method = 'POST';
    generate();
    await waitFor(() => expect(inits()).toBe(1));
    cancel();
    generate();
    await act(async () => {});
    expect(inits()).toBe(1);

    hold = null;
    const answers = apiFetch.getMockImplementation()!;
    apiFetch.mockImplementation(async (path: string, init?: { method?: string }) =>
      path === PLANS
        ? json(initialized('second', [{ title: 'Second ride' }]))
        : answers(path, init),
    );
    await answerFirst(initialized('first', [{ title: 'First ride' }]));
    await screen.findByText('Second ride');
    expect(inits()).toBe(2);
    expect(screen.queryByText('First ride')).toBeNull();
  });

  it('asks for no plan at all when cancelled while it waits for the one before', async () => {
    await startGenerating();
    const answerFirst = holdBack(PLANS);
    hold!.method = 'POST';
    generate();
    await waitFor(() => expect(inits()).toBe(1));
    cancel();
    generate();
    cancel();
    await answerFirst(initialized('first'));
    expect(inits()).toBe(1);
    expect(screen.queryByText('Review your plan')).toBeNull();
  });

  it.each([
    ['is still empty', []],
    ['has arrived', [{ title: 'First ride' }]],
  ])('stays cancelled when a retried preview %s', async (_, workouts) => {
    const answers = apiFetch.getMockImplementation()!;
    apiFetch.mockImplementation(async (path: string, init?: { method?: string }) => {
      if (path === PLANS) return json(initialized('p1'));
      if (path === PREVIEW) return new Response('{}', { status: 500 });
      return answers(path, init);
    });
    await startGenerating();
    generate();
    await screen.findByText('Review your plan');
    const before = writes().length;

    const answerPlan = holdBack('/api/plans/p1');
    fireEvent.click(screen.getByTestId('plan-generator-retry'));
    await waitFor(() => expect(apiFetch).toHaveBeenLastCalledWith('/api/plans/p1'));
    cancel();
    await answerPlan(initialized('p1', workouts).plan);
    expect(writes()).toHaveLength(before);
    expect(screen.queryByText('Review your plan')).toBeNull();
  });

  /** Answers some requests in its own way, the others as before. */
  function answer(routes: Record<string, () => Response>) {
    const answers = apiFetch.getMockImplementation()!;
    apiFetch.mockImplementation(async (path: string, init?: object) =>
      routes[path] ? routes[path]() : answers(path, init),
    );
  }

  it('leads to the active plan when a retried preview is no longer one of a draft', async () => {
    const alert = vi.spyOn(Alert, 'alert').mockImplementation(() => {});
    answer({
      [PLANS]: () => json(initialized('p1')),
      [PREVIEW]: () => new Response('{}', { status: 500 }),
    });
    await startGenerating();
    generate();
    await screen.findByText('Review your plan');
    const before = writes().length;

    answer({
      '/api/plans/p1': () => json({ ...initialized('p1').plan, status: 'ACTIVE' }),
      '/api/plans/active': () => json({ plan: { id: 'p1' } }),
    });
    fireEvent.click(screen.getByTestId('plan-generator-retry'));
    await waitFor(() => expect(onActivated).toHaveBeenCalledWith('p1'));
    await waitFor(() =>
      expect(alert).toHaveBeenCalledWith('Your plan is already active', expect.any(String)),
    );
    expect(writes()).toHaveLength(before);
  });

  it.each([
    ['refuses to activate it', { '/api/plans/p1/activate': 409 }, 'plan-generator-activate'],
    ['has replaced it', { '/api/plans/p1/activate': 404 }, 'plan-generator-activate'],
    ['refuses its preview', { [PREVIEW]: 409 }, 'plan-generator-retry'],
  ])('drops a discarded draft when the server %s', async (_, refusals, button) => {
    answer({
      [PLANS]: () => json(initialized('p1')),
      [PREVIEW]: () => new Response('{}', { status: 500 }),
      '/api/plans/p1': () => json(initialized('p1').plan),
      // The plan the athlete follows until a new one is activated.
      '/api/plans/active': () => json({ plan: { id: 'older' } }),
    });
    await startGenerating();
    generate();
    await screen.findByText('Review your plan');

    answer(
      Object.fromEntries(
        Object.entries(refusals).map(([path, status]) => [
          path,
          () => new Response('{}', { status }),
        ]),
      ),
    );
    fireEvent.click(screen.getByTestId(button));
    await screen.findByText('This plan was discarded or replaced in the meantime.');
    expect(screen.queryByText('Review your plan')).toBeNull();
    expect(screen.queryByTestId('plan-generator-retry')).toBeNull();
    expect(screen.queryByTestId('plan-generator-load-newer')).toBeNull();
    expect(onActivated).not.toHaveBeenCalled();
  });

  it('keeps the review when a retried preview fails, and makes a new plan after an edit', async () => {
    answer({
      [PLANS]: () => json(initialized('p1')),
      [PREVIEW]: () => new Response('{}', { status: 500 }),
      '/api/plans/p1': () => new Response('{}', { status: 500 }),
    });
    await startGenerating();
    generate();
    await screen.findByText('Review your plan');
    fireEvent.click(screen.getByTestId('plan-generator-retry'));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/api/plans/p1'));
    await screen.findByText('Review your plan');
    expect(inits()).toBe(1);

    fireEvent.click(screen.getByText('Back to edit'));
    fireEvent.click(screen.getByTestId('plan-generator-back-timeline'));
    fireEvent.click(screen.getByTestId('plan-duration-8'));
    fireEvent.click(screen.getByTestId('plan-generator-continue-approach'));
    expect(screen.queryByTestId('plan-generator-retry')).toBeNull();
    generate();
    await waitFor(() => expect(inits()).toBe(2));
    const [, init] = apiFetch.mock.calls.filter(([path]) => path === PLANS)[1]!;
    expect(JSON.parse(init.body)).toMatchObject({ durationWeeks: 8 });
  });

  it('can not be tried again without a training day', async () => {
    answer({ [PLANS]: () => new Response('{}', { status: 500 }) });
    await startGenerating();
    generate();
    await screen.findByTestId('plan-generator-retry');
    for (const step of ['timeline', 'sports', 'volume', 'days']) {
      fireEvent.click(screen.getByTestId(`plan-generator-back-${step}`));
    }
    for (const day of [1, 3, 5]) fireEvent.click(screen.getByTestId(`plan-generator-day-${day}`));
    expect(screen.queryByTestId('plan-generator-retry')).toBeNull();
    expect(inits()).toBe(1);
  });

  describe('when a newer plan was created in the meantime', () => {
    async function conflict(body: object = {}) {
      answer({ [PLANS]: () => new Response(JSON.stringify(body), { status: 409 }) });
      await startGenerating();
      generate();
      await screen.findByText(/A newer plan was created/);
    }

    it('does not replace it by trying again', async () => {
      await conflict();
      expect(screen.queryByTestId('plan-generator-retry')).toBeNull();
      generate();
      await act(async () => {});
      expect(inits()).toBe(1);

      fireEvent.click(screen.getByTestId('plan-generator-replace-newer'));
      await waitFor(() => expect(inits()).toBe(2));
    });

    it('offers a new plan when the one that the server names was discarded', async () => {
      await conflict({ data: { newerPlanId: 'p2', newerPlanStatus: 'DRAFT' } });
      answer({
        '/api/plans/p2': () => new Response('{}', { status: 404 }),
        '/api/plans/active': () => json({ plan: { id: 'older' } }),
      });
      fireEvent.click(screen.getByTestId('plan-generator-load-newer'));
      await screen.findByText('This plan was discarded or replaced in the meantime.');
      expect(onActivated).not.toHaveBeenCalled();
      expect(screen.queryByTestId('plan-generator-replace-newer')).toBeNull();

      fireEvent.click(screen.getByTestId('plan-generator-retry'));
      await waitFor(() => expect(inits()).toBe(2));
    });

    it('loads the newer draft', async () => {
      await conflict();
      answer({
        '/api/plans': () => json([{ id: 'p2', status: 'DRAFT' }]),
        '/api/plans/p2': () => json(initialized('p2', [{ title: 'Newer ride' }]).plan),
      });
      fireEvent.click(screen.getByTestId('plan-generator-load-newer'));
      await screen.findByText('Newer ride');
      expect(inits()).toBe(1);
      expect(screen.queryByText(/A newer plan was created/)).toBeNull();
    });

    it('leads to the newer plan when it is active already', async () => {
      await conflict();
      answer({ '/api/plans/active': () => json({ plan: { id: 'p2' } }) });
      fireEvent.click(screen.getByTestId('plan-generator-load-newer'));
      await waitFor(() => expect(onActivated).toHaveBeenCalledWith('p2'));
    });

    it.each([
      ['the server names', { data: { newerPlanId: 'p2', newerPlanStatus: 'ACTIVE' } }],
      ['was created last', {}],
    ])('leads to the active plan that %s, not to an older draft', async (_, body) => {
      await conflict(body);
      const draft = { ...initialized('p1').plan, status: 'DRAFT', createdAt: '2026-12-01T08:00Z' };
      const active = {
        ...initialized('p2').plan,
        status: 'ACTIVE',
        createdAt: '2026-12-02T08:00Z',
      };
      answer({
        '/api/plans': () => json([draft]),
        '/api/plans/p1': () => json(draft),
        '/api/plans/p2': () => json(active),
        '/api/plans/active': () => json({ plan: active }),
      });
      fireEvent.click(screen.getByTestId('plan-generator-load-newer'));
      await waitFor(() => expect(onActivated).toHaveBeenCalledWith('p2'));
    });

    it('loads the newer draft while an older plan is active', async () => {
      await conflict();
      const draft = {
        ...initialized('p2', [{ title: 'Newer ride' }]).plan,
        status: 'DRAFT',
        createdAt: '2026-12-02T08:00Z',
      };
      answer({
        '/api/plans': () => json([draft]),
        '/api/plans/p2': () => json(draft),
        '/api/plans/active': () => json({ plan: { id: 'p1', createdAt: '2026-12-01T08:00Z' } }),
      });
      fireEvent.click(screen.getByTestId('plan-generator-load-newer'));
      await screen.findByText('Newer ride');
      expect(onActivated).not.toHaveBeenCalled();
    });
  });
});

describe('editing a saved draft', () => {
  it('still ends on the day of the goal when the goals load later', async () => {
    const targetDate = '2099-01-01';
    const draft = {
      id: 'p1',
      status: 'DRAFT',
      goalId: 'g1',
      targetDate,
      startDate: localDateYmd(),
    };
    const answers = apiFetch.getMockImplementation()!;
    apiFetch.mockImplementation(async (path: string, init?: { method?: string }) => {
      if (path === '/api/plans') return json([draft]);
      if (path === '/api/plans/p1') return json(draft);
      return answers(path, init);
    });
    goals.query = { data: undefined, isPending: true };
    render(
      <QueryClientProvider client={new QueryClient()}>
        <PlanGeneratorPanel onActivated={onActivated} />
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByTestId('plan-generator-resume-draft'));
    goals.query = { data: [{ ...goal, planEndDateKey: targetDate }] };
    fireEvent.click(screen.getByTestId('plan-generator-back-edit'));
    generate();
    await waitFor(() => expect(writes()).toContain('/api/plans/initialize'));
    const [, init] = apiFetch.mock.calls.find(([path]) => path === '/api/plans/initialize')!;
    const body = JSON.parse(init.body);
    expect(body.endDate).toContain(targetDate);
    expect(body).not.toHaveProperty('durationWeeks');
  });

  it('generates it again with its own settings, except for what was changed', async () => {
    const week = (minutes: number, isRecovery = false) => ({
      volumeTargetMinutes: minutes,
      isRecovery,
      workouts: [],
    });
    const draft = {
      id: 'p1',
      status: 'DRAFT',
      goalId: 'g1',
      startDate: `${localDateYmd()}T00:00:00.000Z`,
      targetDate: '2099-01-01T00:00:00.000Z',
      strategy: 'POLARIZED',
      activityTypes: ['Run'],
      customInstructions: 'No hills',
      recoveryRhythm: 3,
      blocks: [
        { id: 'b1', type: 'BUILD', weeks: Array.from({ length: 16 }, () => week(480)) },
        { id: 'b2', type: 'PEAK', weeks: [week(400), week(288, true), week(360), week(240)] },
      ],
    };
    const answers = apiFetch.getMockImplementation()!;
    apiFetch.mockImplementation(async (path: string, init?: { method?: string }) => {
      if (path === '/api/plans') return json([draft]);
      if (path === '/api/plans/p1') return json(draft);
      return answers(path, init);
    });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <PlanGeneratorPanel onActivated={onActivated} />
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByTestId('plan-generator-resume-draft'));
    fireEvent.click(screen.getByTestId('plan-generator-back-edit'));
    fireEvent.change(screen.getByDisplayValue('No hills'), { target: { value: 'Flat only' } });
    generate();
    await waitFor(() => expect(writes()).toContain('/api/plans/initialize'));
    const [, init] = apiFetch.mock.calls.find(([path]) => path === '/api/plans/initialize')!;
    expect(JSON.parse(init.body)).toMatchObject({
      goalId: 'g1',
      startDate: localDateYmd(),
      durationWeeks: 20,
      volumeHours: 8,
      preferredActivityTypes: ['Run'],
      strategy: 'POLARIZED',
      recoveryRhythm: 3,
      startingPhase: 'BUILD',
      customInstructions: 'Flat only',
    });
  });
});

describe('the training days', () => {
  const slot = (startTime: string) => ({
    name: 'Own slot',
    startTime,
    duration: 60,
    activityTypes: ['Ride'],
  });
  const saved = (dayOfWeek: number, startTime: string) => ({
    dayOfWeek,
    morning: true,
    afternoon: false,
    evening: false,
    slots: [slot(startTime)],
  });

  function open() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <PlanGeneratorPanel onActivated={onActivated} />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByTestId('plan-generator-continue-days'));
    return client;
  }

  function answerSchedule(schedule: () => Response) {
    const answers = apiFetch.getMockImplementation()!;
    apiFetch.mockImplementation(async (path: string, init?: { method?: string }) =>
      path === '/api/availability' && !init?.method ? schedule() : answers(path, init),
    );
  }

  it('keeps the saved days and their times next to an added one', async () => {
    let release = (_response: Response) => {};
    hold = {
      path: '/api/availability',
      answer: new Promise((resolve) => (release = resolve)),
    };
    const client = open();
    expect(screen.queryByTestId('plan-generator-day-2')).toBeNull();
    const schedule = [saved(4, '06:15'), saved(6, '09:30')];
    hold = null;
    answerSchedule(() => json(schedule));
    await act(async () => release(json([saved(4, '06:15')])));
    fireEvent.click(await screen.findByTestId('plan-generator-day-2'));

    // Saturday was added elsewhere in the meantime.
    await act(() => client.invalidateQueries({ queryKey: ['plans', 'availability'] }));

    for (const step of ['volume', 'sports', 'timeline', 'approach']) {
      fireEvent.click(screen.getByTestId(`plan-generator-continue-${step}`));
    }
    generate();
    await waitFor(() => expect(writes()).toContain('/api/availability'));
    const [, init] = apiFetch.mock.calls.find(
      ([path, options]) => path === '/api/availability' && options?.method,
    )!;
    const { availability } = JSON.parse(init.body) as { availability: ReturnType<typeof saved>[] };
    expect(availability.map((day) => [day.dayOfWeek, day.slots[0]?.startTime])).toEqual([
      [2, '14:00'],
      [4, '06:15'],
      [6, '09:30'],
    ]);
  });

  it('come back with their own times when they are chosen again', async () => {
    let schedule: object[] = [saved(2, '06:15'), saved(4, '09:30')];
    const answers = apiFetch.getMockImplementation()!;
    apiFetch.mockImplementation(async (path: string, init?: { method?: string; body?: string }) => {
      if (path === '/api/plans/initialize') return new Response('{}', { status: 500 });
      if (path !== '/api/availability') return answers(path, init);
      if (init?.method) schedule = JSON.parse(init.body!).availability;
      return json(schedule);
    });
    open();
    for (const expected of [
      [[4, '09:30']],
      [
        [2, '06:15'],
        [4, '09:30'],
      ],
    ]) {
      fireEvent.click(await screen.findByTestId('plan-generator-day-2'));
      for (const step of ['volume', 'sports', 'timeline', 'approach']) {
        fireEvent.click(screen.getByTestId(`plan-generator-continue-${step}`));
      }
      generate();
      await screen.findByTestId('plan-generator-retry');
      expect(
        (schedule as ReturnType<typeof saved>[]).map((day) => [
          day.dayOfWeek,
          day.slots[0]?.startTime,
        ]),
      ).toEqual(expected);
      for (const step of ['timeline', 'sports', 'volume', 'days']) {
        fireEvent.click(screen.getByTestId(`plan-generator-back-${step}`));
      }
    }
  });

  it('can be loaded again after a failure, and not skipped', async () => {
    answerSchedule(() => new Response('{}', { status: 500 }));
    open();
    const retry = await screen.findByTestId('plan-generator-days-retry');
    expect(screen.queryByTestId('plan-generator-day-1')).toBeNull();
    answerSchedule(() => json([saved(4, '06:15')]));
    fireEvent.click(retry);
    expect(await screen.findByTestId('plan-generator-day-4')).toBeTruthy();
  });
});

it('offers to load the goals again instead of asking for a first one', () => {
  goals.query = { data: undefined, isLoading: false, failureReason: new Error('500') };
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PlanGeneratorPanel onActivated={onActivated} />
    </QueryClientProvider>,
  );
  expect(screen.queryByText(/Create a goal with a target date/)).toBeNull();
  goals.refetch.mockClear();
  fireEvent.click(screen.getByTestId('plan-generator-goals-retry'));
  expect(goals.refetch).toHaveBeenCalled();
});

it('takes a failed activation back with the review', async () => {
  const answers = apiFetch.getMockImplementation()!;
  apiFetch.mockImplementation(async (path: string, init?: { method?: string }) => {
    if (path.endsWith('/activate')) return new Response('{}', { status: 500 });
    if (path === '/api/plans/initialize') {
      const weeks = [{ id: 'w', workouts: [{ title: 'First ride' }] }];
      return json({ planId: 'p1', plan: { id: 'p1', blocks: [{ id: 'b', weeks }] } });
    }
    return answers(path, init);
  });
  await startGenerating();
  generate();
  await screen.findByText('First ride');
  fireEvent.click(screen.getByTestId('plan-generator-activate'));
  await screen.findByTestId('plan-generator-retry');
  fireEvent.click(screen.getByText('Back to edit'));
  expect(screen.queryByText('First ride')).toBeNull();
  expect(screen.queryByTestId('plan-generator-retry')).toBeNull();
});

it('finishes activation after losing the answer for the now active draft', async () => {
  const answers = apiFetch.getMockImplementation()!;
  apiFetch.mockImplementation(async (path: string, init?: { method?: string }) => {
    if (path === '/api/plans/active') return json({ plan: { id: 'p1' } });
    if (path.endsWith('/activate')) {
      const attempts = writes().filter((write) => write.endsWith('/activate')).length;
      return attempts === 1 ? new Response('{}', { status: 502 }) : json({ jobIds: ['j1'] });
    }
    if (path === '/api/plans/initialize') {
      const weeks = [{ id: 'w', workouts: [{ title: 'First ride' }] }];
      return json({ planId: 'p1', plan: { id: 'p1', blocks: [{ id: 'b', weeks }] } });
    }
    return answers(path, init);
  });
  await startGenerating();
  generate();
  await screen.findByText('First ride');
  fireEvent.click(screen.getByTestId('plan-generator-activate'));
  await waitFor(() => expect(onActivated).toHaveBeenCalledWith('p1'));
  // The first one can have stopped before the workouts were queued.
  expect(writes().filter((path) => path.endsWith('/activate'))).toHaveLength(2);
});
