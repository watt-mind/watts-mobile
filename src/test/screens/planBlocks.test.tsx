import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';

const { apiFetch, showActionSheet } = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  showActionSheet: vi.fn(),
}));
const Nothing = vi.hoisted(() => () => null);

vi.mock('@/src/api/client', () => ({ apiFetch }));
vi.mock('expo-router', () => ({ router: { push: vi.fn() }, Stack: { Screen: Nothing } }));
vi.mock('@/src/components/ActionSheet', () => ({ showActionSheet }));
vi.mock('@/src/components/AnimatedPressable', async () => {
  const { Pressable } = await import('react-native');
  return { AnimatedPressable: Pressable };
});
vi.mock('@/src/components/BottomSheet', () => ({
  BottomSheet: ({ visible, children }: { visible: boolean; children: ReactNode }) =>
    visible ? children : null,
}));
vi.mock('@/src/components/Skeleton', () => ({ ListSkeleton: Nothing }));

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import PlanBlocksScreen from '@/app/(app)/plan/blocks';

const plan = {
  id: 'plan-1',
  blocks: [
    { id: 'b1', order: 1, name: 'First phase', type: 'BASE', durationWeeks: 4 },
    { id: 'b2', order: 2, name: 'Second phase', type: 'BUILD', durationWeeks: 4 },
  ],
};

beforeEach(() => {
  apiFetch.mockReset().mockImplementation(async () => new Response(JSON.stringify({ plan })));
  showActionSheet.mockReset();
});

it('numbers the blocks from 1, as the server does', async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PlanBlocksScreen />
    </QueryClientProvider>,
  );
  const body = (method: string) => {
    const call = apiFetch.mock.calls.find(([, init]) => init?.method === method);
    return call && JSON.parse(call[1].body);
  };

  fireEvent.click(await screen.findByText('Second phase'));
  const options = showActionSheet.mock.calls[0]![0].options as {
    label: string;
    onPress?: () => void;
  }[];
  options.find((option) => option.label === 'Move up')!.onPress!();
  await waitFor(() =>
    expect(body('PUT')).toEqual({
      blocks: [
        { id: 'b2', order: 1 },
        { id: 'b1', order: 2 },
      ],
    }),
  );

  const add = () => screen.getByRole('button', { name: 'Add block' });
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Taper' } });
  await waitFor(() => expect(add().getAttribute('aria-disabled')).not.toBe('true'));
  fireEvent.click(add());
  // Without an order the server adds the block at the end.
  await waitFor(() =>
    expect(body('POST')).toMatchObject({ name: 'Taper', primaryFocus: 'THRESHOLD' }),
  );
  expect(body('POST')).not.toHaveProperty('order');
});

it('renames a block without touching its training focus', async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PlanBlocksScreen />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByText('First phase'));
  const options = showActionSheet.mock.calls[0]![0].options as {
    label: string;
    onPress?: () => void;
  }[];
  act(() => options.find((option) => option.label === 'Rename')!.onPress!());
  fireEvent.change(screen.getByDisplayValue('First phase'), { target: { value: 'Winter' } });
  fireEvent.click(screen.getByText('Save'));
  await waitFor(() => {
    const call = apiFetch.mock.calls.find(([, init]) => init?.method === 'PATCH');
    expect(call && JSON.parse(call[1].body)).toEqual({ name: 'Winter' });
  });
});

it('shows the allowed length of a block instead of changing it', async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PlanBlocksScreen />
    </QueryClientProvider>,
  );
  await screen.findByText('First phase');
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Long' } });
  const add = () => screen.getByRole('button', { name: 'Add block' });
  for (const weeks of ['20', '0']) {
    fireEvent.change(screen.getByLabelText('Duration weeks'), { target: { value: weeks } });
    expect(screen.getByText('Enter a whole number from 1 to 12.')).toBeTruthy();
    expect(add().getAttribute('aria-disabled')).toBe('true');
  }
  fireEvent.change(screen.getByLabelText('Duration weeks'), { target: { value: '12' } });
  await waitFor(() => expect(add().getAttribute('aria-disabled')).not.toBe('true'));
});

it('recognizes the added block when an older server loses the answer', async () => {
  let saved: Record<string, unknown> | undefined;
  apiFetch.mockImplementation(async (_path: string, init?: { method?: string; body: string }) => {
    if (init?.method === 'POST') {
      const { creationId, ...input } = JSON.parse(init.body);
      expect(creationId).toBeTruthy();
      saved = { ...input, id: 'server-id' };
      throw new TypeError('Network request failed');
    }
    return Response.json({
      plan: { ...plan, blocks: saved ? [...plan.blocks, saved] : plan.blocks },
    });
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PlanBlocksScreen />
    </QueryClientProvider>,
  );
  fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Climbing' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add block' }));
  expect(await screen.findByText('Climbing')).toBeTruthy();
  expect(screen.queryByDisplayValue('Climbing')).toBeNull();
});
