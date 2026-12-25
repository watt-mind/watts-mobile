import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Alert } from 'react-native';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
const Nothing = vi.hoisted(() => () => null);
const goal = vi.hoisted(() => ({ id: 'g1', title: 'Spring race', planEndDateKey: null }));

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
  useGoalsQuery: () => ({ data: [goal], refetch: vi.fn() }),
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
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/api/availability'));
  for (const step of ['days', 'volume', 'sports', 'timeline', 'approach']) {
    fireEvent.click(screen.getByTestId(`plan-generator-continue-${step}`));
  }
}

const generate = () => fireEvent.click(screen.getByTestId('plan-generator-generate'));
const cancel = () => fireEvent.click(screen.getByTestId('plan-generator-cancel'));

beforeEach(() => {
  hold = null;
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
