import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

const { profile, ai, saveCoach, nutrition, prefs, update, prefsSave } = vi.hoisted(() => ({
  ai: { available: false as boolean | undefined, query: {} as Record<string, unknown> },
  saveCoach: vi.fn(async (): Promise<{ aiError?: unknown }> => ({})),
  profile: { data: {} as Record<string, unknown> },
  nutrition: { query: {} as Record<string, unknown> },
  prefs: { RECOMMENDATION_READY: true, WORKOUT_ANALYSIS_READY: false, COACH_MESSAGE: false },
  update: vi.fn(),
  prefsSave: { state: {} as Record<string, unknown> },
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
  useAiSettingsAvailableQuery: () => ({ data: ai.available }),
  useAiSettingsLiteQuery: () => ai.query,
  usePatchCoachIdentity: () => ({ isPending: false, mutateAsync: saveCoach }),
}));
vi.mock('@/src/features/nutrition/useNutritionSettings', () => ({
  useNutritionSettingsQuery: () => nutrition.query,
}));
vi.mock('@/src/features/nutrition/NutritionSettingsForm', () => ({
  NutritionSettingsForm: () => null,
}));
vi.mock('@/src/features/notifications/useNotifications', () => ({
  useNotificationPreferencesQuery: () => ({ data: prefs }),
  useUpdateNotificationPreferences: () => ({ mutate: update, ...prefsSave.state }),
}));
vi.mock('@/src/features/notifications/pushToken', () => ({
  getPushPermissionState: async () => 'granted',
}));

import CoachIdentityScreen from '@/app/(app)/(tabs)/more/settings/coach';
import NotificationSettingsScreen from '@/app/(app)/(tabs)/more/settings/notifications';
import NutritionSettingsScreen from '@/app/(app)/(tabs)/more/settings/nutrition';
import { ApiError } from '@/src/api/errors';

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

it('offers no coach settings to save before the saved ones are known', async () => {
  profile.data = { nickname: 'Ada', aiContext: 'old' };
  ai.available = true;
  // Paused: the first request failed, and the next one waits for a connection.
  ai.query = { isFetching: false, failureReason: new TypeError('Network request failed') };
  const { rerender } = render(<CoachIdentityScreen />);
  expect(screen.queryByText('Save')).toBeNull();
  expect(screen.getByText(/check your connection/)).toBeTruthy();

  const saved = { aiPersona: 'Analytical', aiRequireToolApproval: true };
  ai.query = { data: saved };
  rerender(<CoachIdentityScreen />);
  fireEvent.click(screen.getByText('Save'));
  expect(saveCoach).toHaveBeenCalledWith(expect.objectContaining({ ai: saved }));
  await screen.findByText('Coach persona saved.');
});

it('does not call the server too old when it could not be asked', () => {
  profile.data = { nickname: 'Ada', aiContext: 'old' };
  ai.available = undefined;
  ai.query = {};
  render(<CoachIdentityScreen />);
  expect(screen.queryByText(/need a server update/)).toBeNull();
  expect(screen.getByText('Try again')).toBeTruthy();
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

it('says which part of the coach settings was not saved', async () => {
  profile.data = { nickname: 'Ada', aiContext: 'old' };
  ai.available = true;
  ai.query = { data: { aiPersona: 'Analytical', aiRequireToolApproval: true } };
  saveCoach.mockResolvedValueOnce({ aiError: new Error('500') });
  render(<CoachIdentityScreen />);
  fireEvent.click(screen.getByText('Save'));
  expect(await screen.findByText(/^Your nickname and About me are saved, but/)).toBeTruthy();
  expect(screen.queryByText('Coach persona saved.')).toBeNull();
});

it.each([
  [404, /server is too old to store this setting/],
  [500, 'Failed to save changes. Please try again.'],
])('says why a notification setting was not saved after a %s', (status, message) => {
  prefsSave.state = { isError: true, error: new ApiError('no', status) };
  render(<NotificationSettingsScreen />);
  expect(screen.getByText(message)).toBeTruthy();
});
