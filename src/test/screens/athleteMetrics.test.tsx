import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

const { save, profile } = vi.hoisted(() => ({
  save: vi.fn(),
  profile: {
    weightKg: 72,
    weightUnits: 'Kilograms',
    distanceUnits: 'Kilometers',
    ftp: 250,
    maxHr: 185,
    lthr: 165,
  },
}));
const Nothing = vi.hoisted(() => () => null);
vi.mock('expo-router', () => ({ Stack: { Screen: Nothing }, router: {} }));
vi.mock('@/src/auth/AuthContext', () => ({
  useAuth: () => ({ instanceUrl: null, refreshUser: async () => {}, updateAccess: vi.fn() }),
}));
vi.mock('@/src/components/Skeleton', () => ({ Skeleton: Nothing, SkeletonScreen: Nothing }));
vi.mock('@/src/features/account/openInstanceWeb', () => ({ openInstanceWeb: vi.fn() }));
vi.mock('@/src/features/goals/GoalsLiteSection', () => ({ GoalsLiteSection: Nothing }));
vi.mock('@/src/features/profile/AthleteProfileOverview', () => ({
  AthleteProfileOverview: Nothing,
}));
vi.mock('@/src/features/profile/useProfile', () => ({
  useAthleteProfileQuery: () => ({ data: profile }),
  usePatchAthleteMetrics: () => ({ isPending: false, mutateAsync: save }),
}));
vi.mock('@/src/hooks/useKeyboardOverlap', () => ({
  useKeyboardOverlap: () => ({ containerRef: { current: null }, overlap: 0 }),
}));

import { ApiError } from '@/src/api/errors';
import AthleteMetricsScreen from '@/app/(app)/athlete';

it.each([
  ['clears a metric', { ...profile, ftp: null }, 'Metrics saved.'],
  [
    'says so when the server keeps it',
    profile,
    'Your Coach Watts server kept a value that you cleared.',
  ],
])('%s', async (_, answer, message) => {
  save.mockReset().mockResolvedValue(answer);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AthleteMetricsScreen />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByLabelText('Show edit metrics'));
  fireEvent.change(screen.getByLabelText('FTP (W)'), { target: { value: '' } });
  fireEvent.click(screen.getByText('Save metrics'));
  expect(await screen.findByText(message)).toBeTruthy();
  expect(save).toHaveBeenCalledWith({ ftp: null });
});

it('says which weight is possible, and shows why the server refused', async () => {
  save.mockReset().mockRejectedValue(new ApiError('Your weight looks wrong.', 400));
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AthleteMetricsScreen />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByLabelText('Show edit metrics'));
  fireEvent.change(screen.getByLabelText('Weight (kg)'), { target: { value: '13' } });
  fireEvent.click(screen.getByText('Save metrics'));
  expect(screen.getByText('Weight: enter a value from 20 to 350 kg.')).toBeTruthy();
  expect(save).not.toHaveBeenCalled();

  fireEvent.change(screen.getByLabelText('Weight (kg)'), { target: { value: '73' } });
  fireEvent.click(screen.getByText('Save metrics'));
  expect(await screen.findByText('Your weight looks wrong.')).toBeTruthy();
});
