import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

const { profile, nutrition, prefs, update } = vi.hoisted(() => ({
  profile: { data: {} as Record<string, unknown> },
  nutrition: { query: {} as Record<string, unknown> },
  prefs: { RECOMMENDATION_READY: true, WORKOUT_ANALYSIS_READY: false, COACH_MESSAGE: false },
  update: vi.fn(),
}));
vi.mock('@/src/components/Skeleton', () => ({
  DetailSkeleton: () => null,
  Skeleton: () => null,
  SkeletonScreen: () => null,
}));
vi.mock('expo-router', () => ({ Stack: { Screen: () => null }, router: {} }));
vi.mock('@/src/auth/AuthContext', () => ({ useAuth: () => ({ instanceUrl: null }) }));
vi.mock('@/src/features/account/openInstanceWeb', () => ({ openInstanceWeb: vi.fn() }));
vi.mock('@/src/hooks/useTabScrollPadding', () => ({ useTabScrollPadding: () => 0 }));
vi.mock('@/src/features/profile/useProfile', () => ({
  useAthleteProfileQuery: () => ({ data: profile.data, isFetching: false }),
  useAiSettingsAvailableQuery: () => ({ data: false }),
  useAiSettingsLiteQuery: () => ({}),
  usePatchCoachIdentity: () => ({ isPending: false }),
}));
vi.mock('@/src/features/nutrition/useNutritionSettings', () => ({
  useNutritionSettingsQuery: () => nutrition.query,
}));
vi.mock('@/src/features/nutrition/NutritionSettingsForm', () => ({
  NutritionSettingsForm: () => null,
}));
vi.mock('@/src/features/notifications/useNotifications', () => ({
  useNotificationPreferencesQuery: () => ({ data: prefs }),
  useUpdateNotificationPreferences: () => ({ mutate: update }),
}));
vi.mock('@/src/features/notifications/pushToken', () => ({
  getPushPermissionState: async () => 'granted',
}));

import CoachIdentityScreen from '@/app/(app)/(tabs)/more/settings/coach';
import NotificationSettingsScreen from '@/app/(app)/(tabs)/more/settings/notifications';
import NutritionSettingsScreen from '@/app/(app)/(tabs)/more/settings/nutrition';

it('keeps typed instructions when another part of the profile changes', () => {
  profile.data = { nickname: 'Ada', aiContext: 'old', weightKg: 60 };
  const { rerender } = render(<CoachIdentityScreen />);
  const about = () => screen.getByLabelText<HTMLTextAreaElement>('About me');
  fireEvent.change(about(), { target: { value: 'Knee injury' } });

  profile.data = { nickname: 'Ada L.', aiContext: 'old', weightKg: 61 };
  rerender(<CoachIdentityScreen />);
  expect(about().value).toBe('Knee injury');
  expect(screen.getByLabelText<HTMLInputElement>('Nickname').value).toBe('Ada L.');
});

it('says why the nutrition settings are missing without a connection', () => {
  nutrition.query = {
    isLoading: false,
    isPaused: true,
    isError: false,
    error: null,
    failureReason: new TypeError('Network request failed'),
    refetch: vi.fn(),
  };
  render(<NutritionSettingsScreen />);
  expect(screen.getByText(/check your connection/)).toBeTruthy();
  expect(screen.getByText('Retry')).toBeTruthy();
});

it('offers only the notifications that are sent, and saves only what was switched', () => {
  render(<NotificationSettingsScreen />);
  const switches = screen.getAllByRole('switch');
  expect(switches).toHaveLength(1);
  fireEvent.click(switches[0]!);
  expect(update).toHaveBeenCalledWith({ RECOMMENDATION_READY: false }, expect.anything());
});
