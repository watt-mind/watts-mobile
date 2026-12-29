import { AuthFlowError } from '@/src/auth/authErrors';
import { requestTokenRefresh, revokeRefreshToken } from '@/src/auth/oauth';
import type { StoredTokens } from '@/src/auth/tokenStorage';
import { getInstanceUrl } from '@/src/config/instance';
import { trackAuthStage } from '@/src/features/auth/analytics';
import { settleWithin } from '@/src/lib/settleWithin';

/**
 * Everything on this device that belongs to one athlete and must not reach the next one.
 * Each exit from a session (sign-out, rejected session, instance switch) runs all of it.
 *
 * Modules are imported on demand: this file is reachable from the auth context, and the
 * features below import the API client, which depends on auth.
 */

/**
 * The grant is revoked after the push removal, which needs it. That can include the 30 seconds
 * a registration may still take, but then the grant doesn't wait any longer.
 */
const PUSH_REMOVAL_LIMIT_MS = 45_000;

type Step = { label: string; run: () => Promise<unknown> };

const LOCAL_STEPS: Step[] = [
  // First, because others see the watch, and no later start of the app cleans it up.
  {
    label: 'workouts on Apple Watch',
    run: async () => (await import('@/src/features/watch/watchSync')).disableWatchWorkouts(),
  },
  {
    label: 'pending creations',
    run: async () => (await import('@/src/lib/pendingCreations')).clearPendingCreations(),
  },
  {
    label: 'offline check-ins',
    run: async () =>
      (await import('@/src/features/log/offlineWellnessQueue')).clearPendingWellnessCheckin(),
  },
  {
    label: 'health sync state',
    run: async () =>
      (await import('@/src/features/health/clearOnSignOut')).clearHealthSyncOnSignOut(),
  },
  {
    label: 'connect-later choice',
    run: async () => (await import('@/src/features/activation/connectLater')).clearConnectLater(),
  },
  {
    label: 'meal history',
    run: async () =>
      (await import('@/src/features/nutrition/mealHistoryStorage')).clearMealHistory(),
  },
  {
    label: 'notification preferences',
    run: async () =>
      (await import('@/src/features/notifications/api')).clearCachedNotificationPreferences(),
  },
  {
    label: 'session handed to the coach',
    run: async () =>
      (await import('@/src/features/coach/sessionDiscussStore')).clearSessionDiscuss(),
  },
  {
    label: 'home-screen widget',
    run: async () => (await import('@/src/features/today/syncTodayWidget')).clearTodayWidget(),
  },
  {
    label: 'shown notifications',
    run: async () => {
      const Notifications = await import('expo-notifications');
      await Notifications.dismissAllNotificationsAsync();
      await Notifications.setBadgeCountAsync(0);
      await Notifications.clearLastNotificationResponseAsync();
    },
  },
  {
    label: 'last account',
    run: async () => (await import('@/src/features/ai-consent/aiConsent')).forgetLastIdentity(),
  },
];

async function runStep({ label, run }: Step): Promise<void> {
  try {
    await run();
  } catch (error) {
    console.warn(`Failed to clear ${label} during account transition`, error);
  }
}

/** Clears all local data of the departing account. Never rejects; one failure skips nothing. */
export async function clearLocalAccountData(): Promise<void> {
  for (const step of LOCAL_STEPS) await runStep(step);
}

/** A session that has left the device. Its tokens are good for the last requests only. */
export type EndedSession = { instanceUrl: string; tokens: StoredTokens };

async function renewed({ instanceUrl, tokens }: EndedSession): Promise<StoredTokens> {
  const { refreshToken, accessExpiresAt } = tokens;
  if (!refreshToken || !accessExpiresAt || accessExpiresAt > Date.now()) return tokens;
  try {
    const next = await requestTokenRefresh({ instanceBaseUrl: instanceUrl, refreshToken });
    return {
      accessToken: next.accessToken,
      refreshToken: next.refreshToken,
      accessExpiresAt: null,
    };
  } catch {
    return tokens;
  }
}

/** Who is leaving, see `activationIdentity`. The account stays empty when it is not known. */
async function departingIdentity(session: EndedSession | null): Promise<string | null> {
  const instanceUrl = session?.instanceUrl ?? (await getInstanceUrl());
  if (!instanceUrl) return null;
  const { loadLastIdentity } = await import('@/src/features/ai-consent/aiConsent');
  return (await loadLastIdentity(instanceUrl)) ?? `${instanceUrl.replace(/\/$/, '')}|`;
}

/**
 * Tells the server that the athlete has left: no more push notifications for this device, and
 * the grant is revoked. Nobody waits for it, because the device is already signed out, and
 * without a connection these requests only end in timeouts. Null when the server itself
 * rejected the session. Never rejects.
 */
export async function endRemoteSession(session: EndedSession | null): Promise<void> {
  const tokens = session ? renewed(session) : null;
  const endedSession =
    session && tokens
      ? tokens.then(({ accessToken }) => ({ instanceUrl: session.instanceUrl, accessToken }))
      : null;
  // Before anything slow: the local data, and with it the last account, is cleared meanwhile.
  const departing = departingIdentity(session).catch(() => null);
  const removal = runStep({
    label: 'push registration',
    run: async () => {
      const push = await import('@/src/features/notifications/pushRegistration');
      return push.clearPushRegistrationOnSignOut(endedSession, departing);
    },
  });
  await settleWithin(removal, PUSH_REMOVAL_LIMIT_MS);

  const refreshToken = (await tokens)?.refreshToken;
  if (!session || !refreshToken) return;
  const { instanceUrl } = session;
  try {
    await revokeRefreshToken({ instanceBaseUrl: instanceUrl, refreshToken });
    trackAuthStage('session_revoked', { stage: 'revocation', instanceUrl });
  } catch (error) {
    trackAuthStage('session_revocation_failed', {
      stage: 'revocation',
      code: error instanceof AuthFlowError ? error.code : 'revocation_failed',
      instanceUrl,
    });
  }
}
