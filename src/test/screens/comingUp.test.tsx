import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import { localDateYmd } from '@/src/lib/date';

const Nothing = vi.hoisted(() => () => null);
const upcoming = vi.hoisted(() => ({ data: [] as object[] }));

vi.mock('expo-router', () => ({ router: { push: vi.fn() } }));
vi.mock('@/src/components/SportIcon', () => ({ SportIcon: Nothing }));
vi.mock('@/src/features/activity/charts/StructureProfile', () => ({ StructureProfile: Nothing }));
vi.mock('@/src/features/activity/useActivity', () => ({ useUpcomingPlannedQuery: () => upcoming }));
vi.mock('@/src/features/profile/useProfile', () => ({ useAthleteProfileQuery: () => ({}) }));

import { ComingUpStrip } from '@/src/features/today/coming-up-strip';

it('lists only sessions that are still to do', () => {
  const date = `${localDateYmd()}T00:00:00.000Z`;
  upcoming.data = [
    { id: 'p1', title: 'Skipped ride', date, completionStatus: 'SKIPPED' },
    { id: 'p2', title: 'Finished run', date, completionStatus: 'COMPLETED' },
    { id: 'p3', title: 'Evening swim', date, completionStatus: 'PENDING' },
  ];
  render(<ComingUpStrip />);
  expect(screen.getByText('Evening swim')).toBeTruthy();
  expect(screen.queryByText('Skipped ride')).toBeNull();
  expect(screen.queryByText('Finished run')).toBeNull();
});
