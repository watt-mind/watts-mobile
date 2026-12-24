/**
 * Everything on this device that belongs to one athlete and must not reach the next one.
 * Each exit from a session (sign-out, rejected session, instance switch) runs all of it.
 *
 * Modules are imported on demand: this file is reachable from the auth context, and the
 * features below import the API client, which depends on auth.
 */
type Step = { label: string; run: () => Promise<unknown> };

const LOCAL_STEPS: Step[] = [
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

/**
 * Stops this device's push notifications for the departing account.
 * `sessionUsable`: whether the session can still authenticate, so call it before revoking.
 */
export async function clearPushForAccount(sessionUsable: boolean): Promise<void> {
  await runStep({
    label: 'push registration',
    run: async () =>
      (
        await import('@/src/features/notifications/pushRegistration')
      ).clearPushRegistrationOnSignOut({ sessionUsable }),
  });
}
