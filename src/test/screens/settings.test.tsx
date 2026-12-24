import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Alert, type AlertButton } from 'react-native';
import { describe, expect, it, vi } from 'vitest';

const { router, signOut } = vi.hoisted(() => ({
  router: { replace: vi.fn(), push: vi.fn(), back: vi.fn(), canGoBack: vi.fn() },
  signOut: vi.fn(async () => {}),
}));
vi.mock('expo-router', () => ({ router, Stack: { Screen: () => null } }));
vi.mock('@/src/auth/AuthContext', () => ({
  useAuth: () => ({ instanceUrl: 'https://coachwatts.com', user: { id: 'u1' }, signOut }),
}));
vi.mock('@/src/features/ai-consent/aiConsent', () => ({ withdrawAiConsent: vi.fn() }));
vi.mock('@/src/features/ai-consent/useAiConsent', () => ({
  useAiConsent: () => ({ identity: null }),
}));
vi.mock('@/src/features/subscriptions/gating', () => ({
  canAcquireNativeSubscription: () => false,
}));
vi.mock('@/src/features/subscriptions/useSubscriptions', () => ({
  useSubscriptionSummary: () => ({ data: undefined }),
}));
vi.mock('@/src/features/health/orchestrator', () => ({ bumpHealthSyncGeneration: vi.fn() }));
vi.mock('@/src/features/log/healthAuth', () => ({
  getHealthAuthStatus: vi.fn(async () => ({ status: 'connected' })),
}));
vi.mock('@/src/features/log/useLogTabPreference', () => ({
  useLogTabPreference: () => ({ preference: 'both' }),
}));
vi.mock('@/src/features/profile/useProfile', () => ({
  useAthleteProfileQuery: () => ({ data: undefined }),
}));
vi.mock('@/src/theme/useThemePreference', () => ({
  useThemePreference: () => ({ preference: 'system' }),
}));
vi.mock('@/src/features/account/confirmAccountDeletion', () => ({
  confirmAccountDeletion: vi.fn(),
}));
vi.mock('@/src/features/account/openInstanceWeb', () => ({ openInstanceWeb: vi.fn() }));
vi.mock('@/src/features/integrations/useIntegrationStatus', () => ({
  useIntegrationStatus: () => ({ rows: [], isLoading: false, isError: false }),
}));
vi.mock('@/src/hooks/useTabScrollPadding', () => ({ useTabScrollPadding: () => 0 }));

import SettingsScreen from '@/app/(app)/(tabs)/more/settings/index';

const alert = vi.spyOn(Alert, 'alert').mockImplementation(() => {});

/** Presses a button of the dialog that opened last. */
function pressInDialog(text: string) {
  const buttons: AlertButton[] = alert.mock.lastCall?.[2] ?? [];
  const button = buttons.find((entry) => entry.text === text);
  expect(button).toBeDefined();
  void button?.onPress?.();
}

async function chooseSignOut() {
  render(<SettingsScreen />);
  await screen.findByText('Connected');
  fireEvent.click(screen.getByText('Server'));
  pressInDialog('Sign out & change');
}

describe('changing the server in the settings', () => {
  it('signs out, then opens the instance screen', async () => {
    await chooseSignOut();
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/(auth)/instance'));
    expect(signOut).toHaveBeenCalledOnce();
  });

  it('says when the sign-out failed, and stays', async () => {
    signOut.mockRejectedValueOnce(new Error('keychain locked'));
    await chooseSignOut();
    await waitFor(() =>
      expect(alert).toHaveBeenLastCalledWith('Could not sign out', expect.any(String)),
    );
    expect(router.replace).not.toHaveBeenCalled();
  });
});
