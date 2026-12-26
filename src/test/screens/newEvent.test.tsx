import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

const { create } = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock('expo-router', () => ({ Stack: { Screen: () => null }, router: { replace: vi.fn() } }));
vi.mock('@/src/components/DateYmdField', () => ({ DateYmdField: () => null }));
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
