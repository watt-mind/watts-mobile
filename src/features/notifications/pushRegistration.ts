import { settleWithin } from '@/src/lib/settleWithin';
import { deleteItemAsync, getItemAsync, setItemAsync } from '@/src/storage/secureStorage';

import { fetchNotificationPreferences, registerMobileDevice, unregisterMobileDevice } from './api';
import {
  acquireExpoPushToken,
  clearStoredPushToken,
  getAppVersion,
  getStoredPushToken,
  resolveDevicePlatform,
  stopPushDelivery,
  storePushToken,
} from './pushToken';

// Persisted (SecureStore, same mechanism pushToken.ts uses for the token itself) so a
// push token that failed to unregister on sign-out gets a retry on next launch/foreground
// instead of staying registered server-side for a session the user already left.
const PENDING_UNREGISTER_KEY = 'watts.push.pendingUnregisterToken';

async function markPendingPushUnregister(token: string): Promise<void> {
  try {
    await setItemAsync(PENDING_UNREGISTER_KEY, token);
  } catch (error) {
    console.warn('Failed to persist pending push unregister token', error);
  }
}

async function clearPendingPushUnregister(): Promise<void> {
  try {
    await deleteItemAsync(PENDING_UNREGISTER_KEY);
  } catch (error) {
    console.warn('Failed to clear pending push unregister token', error);
  }
}

/**
 * The removal of the last sign-out. Sign-out itself stops waiting after a while, but a new
 * registration must come after it, or the late removal would detach the new account.
 */
let signOutRemoval: Promise<void> = Promise.resolve();
const SIGN_OUT_REMOVAL_WAIT_MS = 60_000;

export type PushRegistrationStatus =
  | { state: 'skipped'; reason: string }
  | { state: 'registered'; token: string }
  | { state: 'unavailable'; token: string }
  | { state: 'failed'; error: string };

export async function registerPushForAuthenticatedSession(): Promise<PushRegistrationStatus> {
  await settleWithin(signOutRemoval, SIGN_OUT_REMOVAL_WAIT_MS);

  const platform = resolveDevicePlatform();
  if (!platform) {
    return { state: 'skipped', reason: 'Push registration is not supported on this platform' };
  }

  const token = await acquireExpoPushToken();
  if (!token) {
    return { state: 'skipped', reason: 'Notification permission not granted or token unavailable' };
  }

  await storePushToken(token);

  let preferences: Awaited<ReturnType<typeof fetchNotificationPreferences>> | undefined;
  try {
    preferences = await fetchNotificationPreferences();
  } catch (error) {
    console.warn('Push registration continuing without preferences payload', error);
  }

  const result = await registerMobileDevice({
    token,
    platform,
    appVersion: getAppVersion(),
    ...(preferences ? { preferences } : {}),
  });

  if (result.ok) {
    // The device belongs to this account now. A leftover removal would take it away again.
    await clearPendingPushUnregister();
    return { state: 'registered', token };
  }

  if (result.unavailable) {
    return { state: 'unavailable', token };
  }

  return { state: 'failed', error: result.error };
}

/** Sign-out waits for this, so a dead connection must not hold it up for long. */
const SIGN_OUT_UNREGISTER_TIMEOUT_MS = 5_000;

export function clearPushRegistrationOnSignOut(options: {
  /** False once the server rejected the session: it can't authenticate the request anymore. */
  sessionUsable: boolean;
}): Promise<void> {
  const removal = removePushRegistration(options.sessionUsable);
  signOutRemoval = removal.catch(() => undefined);
  return removal;
}

async function removePushRegistration(sessionUsable: boolean): Promise<void> {
  const token = await getStoredPushToken();
  if (token) {
    try {
      if (!sessionUsable) throw new Error('Session no longer accepted');
      await unregisterMobileDevice(token, { timeoutMs: SIGN_OUT_UNREGISTER_TIMEOUT_MS });
      await clearPendingPushUnregister();
    } catch (error) {
      console.warn('Failed to unregister push device on sign-out', error);
      // The server still knows this device. Remember the token for the next session that can
      // authenticate, and stop delivery on the device itself, which can take long offline.
      await markPendingPushUnregister(token);
      await stopPushDelivery();
    }
  }
  try {
    await clearStoredPushToken();
  } catch (error) {
    console.warn('Failed to clear local push token on sign-out', error);
  }
}

/**
 * Retries a push-device unregistration that failed during a previous sign-out.
 * No-op when there is nothing pending. Needs a signed-in session, and must not overlap
 * with a registration of the same device: PushNotificationsBootstrap runs them in turn.
 */
export async function retryPendingPushUnregistration(): Promise<void> {
  let pendingToken: string | null = null;
  try {
    pendingToken = await getItemAsync(PENDING_UNREGISTER_KEY);
  } catch (error) {
    console.warn('Failed to read pending push unregister token', error);
    return;
  }

  if (!pendingToken) {
    return;
  }

  try {
    await unregisterMobileDevice(pendingToken);
    await clearPendingPushUnregister();
  } catch (error) {
    console.warn('Retry of pending push unregistration failed, will retry again later', error);
  }
}
