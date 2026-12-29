import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock('@/src/api/client', () => ({ apiFetch }));
vi.mock('@/src/components/BottomSheet', () => ({
  BottomSheet: ({ visible, children }: { visible: boolean; children: ReactNode }) =>
    visible ? children : null,
}));

import { PlanSessionEditorSheet } from '@/src/features/plans/PlanSessionEditorSheet';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

it.each([0, 2])('can pick day %i after the session was moved elsewhere', async (index) => {
  const saves: Record<string, unknown>[] = [];
  apiFetch.mockImplementation(async (_path: string, init?: { method?: string; body: string }) => {
    if (!init?.method) return json({ id: 's1', date: '2027-01-06T00:00:00.000Z' });
    saves.push(JSON.parse(init.body));
    return json({}, saves.length === 1 ? 409 : 200);
  });
  const onClose = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PlanSessionEditorSheet
        visible
        onClose={onClose}
        context={{
          mode: 'edit',
          plannedId: 's1',
          dateKey: '2027-01-05',
          title: 'Long ride',
          type: 'Ride',
          durationSec: 3600,
          weekDayKeys: ['2027-01-05', '2027-01-06', '2027-01-07'],
        }}
      />
    </QueryClientProvider>,
  );
  fireEvent.click(within(screen.getByTestId('plan-session-editor-day')).getAllByRole('radio')[2]!);
  fireEvent.click(screen.getByText('Save'));
  await screen.findByText(/changed|Could not save session/);
  fireEvent.click(
    within(screen.getByTestId('plan-session-editor-day')).getAllByRole('radio')[index]!,
  );
  await waitFor(() => {
    fireEvent.click(screen.getByText('Save'));
    expect(onClose).toHaveBeenCalled();
  });
  expect(saves[0]).toMatchObject({ date: '2027-01-07', sourceDate: '2027-01-05' });
  expect(saves.at(-1)).toMatchObject({
    date: index === 0 ? '2027-01-05' : '2027-01-07',
    sourceDate: '2027-01-06',
  });
});
