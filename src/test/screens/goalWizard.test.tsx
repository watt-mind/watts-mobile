import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

const { create, router } = vi.hoisted(() => ({
  create: vi.fn(async (_input: object) => ({ id: 'g' })),
  router: { push: vi.fn() },
}));
vi.mock('expo-router', async () => {
  const { useEffect } = await import('react');
  return { useFocusEffect: (fn: () => () => void) => useEffect(fn, [fn]), router };
});
vi.mock('@/src/components/Skeleton', () => ({ Skeleton: () => null }));
vi.mock('@/src/components/DateYmdField', () => ({
  DateYmdField: ({ error }: { error?: string | null }) => <div data-testid="deadline">{error}</div>,
}));
vi.mock('@/src/features/events/useEvents', () => ({
  useEventsListQuery: () => ({
    data: [{ id: 'e1', title: 'Club race', date: '2027-05-01T00:00:00.000Z', type: 'RACE' }],
    refetch: vi.fn(),
  }),
}));
vi.mock('@/src/features/profile/useProfile', () => ({
  useAthleteProfileQuery: () => ({ data: { weightUnits: 'Pounds', distanceUnits: 'Miles' } }),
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

it('says next to the button what is missing, and sends no race type that was taken back', async () => {
  render(<EventGoalWizard onCreated={vi.fn()} />);
  fireEvent.click(screen.getByText('Event Preparation'));
  fireEvent.click(screen.getByText('Club race'));
  press('goal-wizard-continue-configure');
  const roadRace = screen.getByTestId('goal-wizard-event-type-Road-Race');
  fireEvent.click(roadRace);
  fireEvent.click(roadRace);

  fireEvent.change(screen.getByTestId('goal-wizard-title'), { target: { value: '' } });
  press('goal-wizard-submit');
  const error = screen.getByText('Enter a goal title (at least 2 characters).');
  expect(
    error.compareDocumentPosition(screen.getByTestId('goal-wizard-notes')) &
      Node.DOCUMENT_POSITION_PRECEDING,
  ).toBeTruthy();
  expect(create).not.toHaveBeenCalled();

  fireEvent.change(screen.getByTestId('goal-wizard-title'), { target: { value: 'My race' } });
  press('goal-wizard-submit');
  await waitFor(() => expect(create).toHaveBeenCalledOnce());
  expect(create.mock.calls[0]![0]).not.toHaveProperty('eventType');
});

it('marks the deadline when that is missing', () => {
  render(<EventGoalWizard onCreated={vi.fn()} />);
  fireEvent.click(screen.getByText('Body Composition'));
  fireEvent.change(screen.getByTestId('goal-wizard-title'), { target: { value: 'Lose 5 kg' } });
  expect(screen.getByTestId('deadline').textContent).toBe('');
  press('goal-wizard-submit');
  expect(screen.getByTestId('deadline').textContent).toBe('Enter a target date for this goal.');
});

it('asks for a weight in the unit of the athlete', () => {
  render(<EventGoalWizard onCreated={vi.fn()} />);
  fireEvent.click(screen.getByText('Body Composition'));
  expect(screen.getByLabelText('Target weight (lbs)')).toBeTruthy();
});

it('does not navigate from a closed goal form', async () => {
  const pending = Promise.withResolvers<{ id: string }>();
  create.mockReturnValueOnce(pending.promise);
  const onCreated = vi.fn();
  const view = render(<EventGoalWizard onCreated={onCreated} />);
  fireEvent.click(screen.getByText('Event Preparation'));
  fireEvent.click(screen.getByText('Club race'));
  press('goal-wizard-continue-configure');
  fireEvent.change(screen.getByTestId('goal-wizard-title'), { target: { value: 'Race' } });
  press('goal-wizard-submit');
  expect(create).toHaveBeenCalled();
  view.unmount();
  await act(async () => pending.resolve({ id: 'g' }));
  expect(onCreated).not.toHaveBeenCalled();
});
