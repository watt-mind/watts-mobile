import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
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

async function startGenerating() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PlanGeneratorPanel onActivated={vi.fn()} />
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
});
