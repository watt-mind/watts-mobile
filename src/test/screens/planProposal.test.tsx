import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Alert } from 'react-native';
import { beforeEach, expect, it, vi } from 'vitest';

const apiFetch = vi.hoisted(() => vi.fn());
const push = vi.hoisted(() => vi.fn());

vi.mock('expo-router', () => ({ router: { push } }));
vi.mock('@/src/api/client', () => ({ apiFetch }));
vi.mock('@/src/features/watch/watchSync', () => ({ syncWatchWorkouts: vi.fn() }));

import { PlanProposalCard } from '@/src/features/plans/PlanProposalCard';

const open = {
  id: 'p1',
  kind: 'UNWELL',
  status: 'OPEN',
  changes: [
    { action: 'SKIP', workoutId: 'w1', title: 'Threshold ride', date: '2026-12-28' },
    {
      action: 'SHORTEN',
      workoutId: 'w2',
      title: 'Long run',
      date: '2026-12-30',
      fromSec: 7200,
      toSec: 3600,
    },
    { action: 'MOVE', workoutId: 'w3', title: 'Hills', date: '2026-12-29', to: '2026-12-31' },
  ],
};

/** What the server has now, and how it takes an answer. */
let current: object | null;
let answer: (body: { answer: string }) => Response;

const json = (body: object, status = 200) => new Response(JSON.stringify(body), { status });

beforeEach(() => {
  current = open;
  answer = ({ answer: choice }) => {
    current = choice === 'dismiss' ? null : { ...open, status: 'ACCEPTED' };
    return json({ proposal: current });
  };
  apiFetch.mockImplementation(async (path: string, init?: RequestInit) =>
    path === '/api/plan-proposals/current'
      ? json({ proposal: current })
      : answer(JSON.parse(String(init?.body)) as { answer: string }),
  );
});

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <PlanProposalCard />
    </QueryClientProvider>,
  );
}

const answers = () =>
  apiFetch.mock.calls
    .filter(([path]) => path === '/api/plan-proposals/p1')
    .map(([, init]) => JSON.parse(String((init as RequestInit).body)) as object);

it('lists the changes and opens their session', async () => {
  show();
  expect(await screen.findByText('Take it easy while you recover?')).toBeTruthy();
  expect(screen.getByText('Mon, Dec 28: skip')).toBeTruthy();
  expect(screen.getByText('Wed, Dec 30: 2h → 1h')).toBeTruthy();
  expect(screen.getByText('Tue, Dec 29 → Thu, Dec 31')).toBeTruthy();
  fireEvent.click(screen.getByText('Long run'));
  expect(push).toHaveBeenCalledWith(expect.stringContaining('w2'));
});

it('accepts, then offers to undo', async () => {
  show();
  fireEvent.click(await screen.findByText('Change my plan'));
  expect(await screen.findByText('Your plan has been changed')).toBeTruthy();
  expect(screen.queryByText('Change my plan')).toBeNull();
  fireEvent.click(screen.getByText('Undo'));
  await waitFor(() => expect(answers()).toEqual([{ answer: 'accept' }, { answer: 'undo' }]));
});

it('goes away when the athlete keeps the plan', async () => {
  show();
  fireEvent.click(await screen.findByText('Keep it as it is'));
  await waitFor(() => expect(screen.queryByTestId('plan-proposal')).toBeNull());
  expect(answers()).toEqual([{ answer: 'dismiss' }]);
});

it('says why a suggestion that no longer fits goes away', async () => {
  const alert = vi.spyOn(Alert, 'alert').mockImplementation(() => {});
  answer = () => {
    current = null;
    return json({ message: 'stale' }, 409);
  };
  show();
  fireEvent.click(await screen.findByText('Change my plan'));
  await waitFor(() => expect(screen.queryByTestId('plan-proposal')).toBeNull());
  expect(alert).toHaveBeenCalledWith(
    'Your plan could not be changed',
    'Your plan has changed in the meantime, so this suggestion no longer fits.',
  );
});

it('confirms acceptance but reports an ambiguous lost undo', async () => {
  const alert = vi.spyOn(Alert, 'alert').mockImplementation(() => {});
  answer = ({ answer: choice }) => {
    current = choice === 'accept' ? { ...open, status: 'ACCEPTED' } : null;
    throw new TypeError('Network request failed');
  };
  show();
  fireEvent.click(await screen.findByText('Change my plan'));
  fireEvent.click(await screen.findByText('Undo'));
  await waitFor(() => expect(screen.queryByTestId('plan-proposal')).toBeNull());
  expect(alert).toHaveBeenCalledWith('We couldn’t confirm your answer', expect.any(String));
});

it('keeps the suggestion when the answer did not get through', async () => {
  const alert = vi.spyOn(Alert, 'alert').mockImplementation(() => {});
  answer = () => {
    throw new TypeError('Network request failed');
  };
  show();
  fireEvent.click(await screen.findByText('Keep it as it is'));
  await waitFor(() =>
    expect(alert).toHaveBeenCalledWith('We couldn’t confirm your answer', expect.any(String)),
  );
  expect(screen.getByText('Change my plan')).toBeTruthy();
});

it.each([
  ['an older server', () => new Response('', { status: 404 })],
  ['a kind this app does not know', () => json({ proposal: { ...open, kind: 'TAPER' } })],
  [
    'a change this app does not know',
    () => json({ proposal: { ...open, changes: [{ ...open.changes[0], action: 'SWAP' }] } }),
  ],
])('shows nothing for %s', async (_name, respond) => {
  apiFetch.mockImplementation(async () => respond());
  show();
  await waitFor(() => expect(apiFetch).toHaveBeenCalled());
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(screen.queryByTestId('plan-proposal')).toBeNull();
});

it('shows both times of a move', async () => {
  current = {
    ...open,
    kind: 'MISSED',
    changes: [{ ...open.changes[2], fromTime: '07:00', startTime: '18:00' }],
  };
  show();
  expect(await screen.findByText(/7:00.*→.*6:00/)).toBeTruthy();
});
