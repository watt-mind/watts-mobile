import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

const { create, router } = vi.hoisted(() => ({
  create: vi.fn(async (_input: object) => ({ id: 'g' })),
  router: { push: vi.fn() },
}));
vi.mock('expo-router', () => ({ router }));
vi.mock('@/src/components/Skeleton', () => ({ Skeleton: () => null }));
vi.mock('@/src/components/DateYmdField', () => ({ DateYmdField: () => null }));
vi.mock('@/src/features/events/useEvents', () => ({
  useEventsListQuery: () => ({
    data: [{ id: 'e1', title: 'Club race', date: '2027-05-01T00:00:00.000Z', type: 'RACE' }],
    refetch: vi.fn(),
  }),
}));
vi.mock('@/src/features/goals/useGoals', () => ({
  useCreateGoalMutation: () => ({ mutateAsync: create, isPending: false }),
}));

import { EventGoalWizard } from '@/src/features/goals/EventGoalWizard';

const press = (testID: string) => fireEvent.click(screen.getByTestId(testID));

it('lets a race be entered during activation although there are events', () => {
  render(<EventGoalWizard onCreated={vi.fn()} onCreateEvent={null} />);
  fireEvent.click(screen.getByText('Event Preparation'));
  fireEvent.click(screen.getByText('Club race'));
  press('goal-wizard-continue-stub');
  expect(screen.queryByDisplayValue('Club race')).toBeNull();
  expect(screen.queryByTestId('goal-wizard-continue-stub')).toBeNull();
});

it('leads to a new event from a list without the right one', () => {
  render(<EventGoalWizard onCreated={vi.fn()} />);
  fireEvent.click(screen.getByText('Event Preparation'));
  press('goal-wizard-create-event');
  expect(router.push).toHaveBeenCalledOnce();
});

it('restates a pace typed as decimal minutes', async () => {
  render(<EventGoalWizard onCreated={vi.fn()} />);
  fireEvent.click(screen.getByText('Performance'));
  fireEvent.click(screen.getByText('5k Pace (min/km)'));
  const target = screen.getByTestId<HTMLInputElement>('goal-wizard-target-value');
  fireEvent.focus(target);
  fireEvent.change(target, { target: { value: '4.3' } });
  fireEvent.blur(target);
  await waitFor(() => expect(target.value).toBe('4:18'));
});
