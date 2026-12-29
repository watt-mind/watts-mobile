import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { router } from 'expo-router';
import { beforeEach, expect, it, vi } from 'vitest';

const { create } = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock('expo-router', async () => {
  const { useEffect } = await import('react');
  return {
    useFocusEffect: (fn: () => () => void) => useEffect(fn, [fn]),
    Stack: { Screen: () => null },
    router: { replace: vi.fn() },
  };
});
vi.mock('@/src/features/profile/useAthleteToday', () => ({ useAthleteToday: () => '2027-03-14' }));
vi.mock('@/src/components/DateYmdField', () => ({
  DateYmdField: ({ minimumDate, value }: { minimumDate: Date; value: string }) => (
    <span>
      {minimumDate?.getDate()}/{value}
    </span>
  ),
}));
vi.mock('@/src/features/events/useEvents', () => ({
  useCreateEventMutation: () => ({ mutateAsync: create, isPending: false }),
}));
vi.mock('@/src/hooks/useKeyboardOverlap', () => ({
  useKeyboardOverlap: () => ({ containerRef: { current: null }, overlap: 0 }),
}));

import NewEventScreen from '@/app/(app)/events/new';
import { ApiError } from '@/src/api/errors';

beforeEach(() => {
  create.mockReset();
  render(<NewEventScreen />);
  fireEvent.change(screen.getByTestId('event-create-title'), { target: { value: 'Club race' } });
});

it('starts the race picker on the profile calendar', () => {
  expect(screen.getByText('14/2027-05-14')).toBeTruthy();
});
it('offers no retry for entries that the server refused', async () => {
  create.mockRejectedValue(new ApiError('The end is before the start.', 400));
  fireEvent.click(screen.getByTestId('event-create-submit'));
  expect(await screen.findByText('The end is before the start.')).toBeTruthy();
  expect(screen.queryByTestId('event-create-retry')).toBeNull();
});

it.each([new TypeError('Network request failed'), new ApiError('Bad Gateway', 502)])(
  'offers a retry after "%s"',
  async (error) => {
    create.mockRejectedValue(error);
    fireEvent.click(screen.getByTestId('event-create-submit'));
    fireEvent.click(await screen.findByTestId('event-create-retry'));
    await vi.waitFor(() => expect(create).toHaveBeenCalledTimes(2));
  },
);

it('never replaces a later screen after the race is saved', async () => {
  const pending = Promise.withResolvers<{ id: string }>();
  create.mockReturnValueOnce(pending.promise);
  fireEvent.click(screen.getByTestId('event-create-submit'));
  expect(screen.queryByTestId('event-create-title')).toBeNull();
  cleanup();
  await act(async () => pending.resolve({ id: 'race' }));
  expect(router.replace).not.toHaveBeenCalled();
});
it('confirms success even if navigation leaves the screen mounted', async () => {
  create.mockResolvedValueOnce({ id: 'race' });
  fireEvent.click(screen.getByTestId('event-create-submit'));
  expect(await screen.findByText('Saved')).toBeTruthy();
  expect(router.replace).toHaveBeenCalledOnce();
  expect(screen.queryByTestId('event-create-submit')).toBeNull();
});
