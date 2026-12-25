import {
  assertAuthSessionCurrent,
  getAuthSessionGeneration,
} from '@/src/auth/authSessionGeneration';
import { settleWithin } from '@/src/lib/settleWithin';
import { deleteItemAsync, getItemAsync, setItemAsync } from '@/src/storage/secureStorage';

import { registerMobileDevice, unregisterMobileDevice } from './api';
import {
  acquireExpoPushToken,
  clearStoredPushToken,
  getAppVersion,
  getStoredPushRegistration,
  resolveDevicePlatform,
  stopPushDelivery,
  storePushToken,
} from './pushToken';

/**
 * Devices a server still knows although their athlete has signed out here. Kept across starts,
 * and removed when the same athlete signs in to the same server again: another server, or
 * another account, would report success without removing anything.
 */
const PENDING_REMOVALS_KEY = 'watts.push.pendingRemovals';
/** One token without its origin, written by older builds. */
const LEGACY_PENDING_KEY = 'watts.push.pendingUnregisterToken';

/**
 * `identity` is the instance and the account, see `activationIdentity`. Older builds didn't
 * store it: then the account is empty (`<instance>|`), or all of it is null. Success says
 * nothing about such a removal, so it is kept, and `askedAs` lists who has tried already.
 */
type PendingRemoval = { identity: string | null; token: string; askedAs?: string[] };

function sameRemoval(a: PendingRemoval, b: PendingRemoval): boolean {
  return a.identity === b.identity && a.token === b.token;
}

function instanceOf(identity: string | null): string | null {
  return identity?.split('|')[0] ?? null;
}

function mayBelongTo(removal: PendingRemoval, identity: string): boolean {
  if (removal.askedAs?.includes(identity)) return false;
  return (
    removal.identity === null ||
    removal.identity === identity ||
    removal.identity === `${instanceOf(identity)}|`
  );
}

async function readPendingRemovals(): Promise<PendingRemoval[]> {
  const legacy = await getItemAsync(LEGACY_PENDING_KEY);
  const raw = await getItemAsync(PENDING_REMOVALS_KEY);
  let stored: PendingRemoval[] = [];
  try {
    if (raw) stored = JSON.parse(raw) as PendingRemoval[];
  } catch {
    // Unreadable: nothing left to retry.
  }
  return legacy ? [...stored, { identity: null, token: legacy }] : stored;
}

/** Changes run one after another, or parallel ones lose entries. */
let pendingQueue: Promise<void> = Promise.resolve();

function changePendingRemovals(
  change: (removals: PendingRemoval[]) => PendingRemoval[],
): Promise<void> {
  pendingQueue = pendingQueue.then(async () => {
    try {
      const next = change(await readPendingRemovals());
      if (next.length > 0) await setItemAsync(PENDING_REMOVALS_KEY, JSON.stringify(next));
      else await deleteItemAsync(PENDING_REMOVALS_KEY);
      await deleteItemAsync(LEGACY_PENDING_KEY);
    } catch (error) {
      console.warn('Failed to store the pending push removals', error);
    }
  });
  return pendingQueue;
}

function addPendingRemoval(removal: PendingRemoval): Promise<void> {
  return changePendingRemovals((all) => [
    ...all.filter((entry) => !sameRemoval(entry, removal)),
    removal,
  ]);
}

function rememberAsked(removal: PendingRemoval, identity: string): Promise<void> {
  return changePendingRemovals((all) =>
    all.map((entry) =>
      sameRemoval(entry, removal)
        ? { ...entry, askedAs: [...(entry.askedAs ?? []), identity] }
        : entry,
    ),
  );
}

function dropPendingRemoval(removal: PendingRemoval): Promise<void> {
  return changePendingRemovals((all) => all.filter((entry) => !sameRemoval(entry, removal)));
}

/**
 * The removals of past sign-outs. Sign-out itself doesn't wait for them, but a new
 * registration must come after them, or a late one would detach the new account.
 */
let signOutRemoval: Promise<unknown> = Promise.resolve();
const SIGN_OUT_REMOVAL_WAIT_MS = 60_000;

/** The registration on its way to the server. A removal must come after it, or it has no effect. */
let registrationRequest: Promise<unknown> | null = null;
const REGISTRATION_REQUEST_WAIT_MS = 5_000;

export type PushRegistrationStatus =
  | { state: 'skipped'; reason: string }
  | { state: 'registered'; token: string }
  | { state: 'unavailable'; token: string }
  | { state: 'failed'; error: string };

/** Registers this device for `identity`, the account of `session`. */
export async function registerPushForAuthenticatedSession(
  identity: string,
  session = getAuthSessionGeneration(),
): Promise<PushRegistrationStatus> {
  await settleWithin(signOutRemoval, SIGN_OUT_REMOVAL_WAIT_MS);
  assertAuthSessionCurrent(session);

  const platform = resolveDevicePlatform();
  if (!platform) {
    return { state: 'skipped', reason: 'Push registration is not supported on this platform' };
  }

  const token = await acquireExpoPushToken();
  if (!token) {
    return { state: 'skipped', reason: 'Notification permission not granted or token unavailable' };
  }

  assertAuthSessionCurrent(session);
  await storePushToken(token, identity);
  assertAuthSessionCurrent(session);

  // Without preferences: the server keeps the saved ones, which this device may not know.
  const request = registerMobileDevice({ token, platform, appVersion: getAppVersion() });
  registrationRequest = request;
  const result = await request.finally(() => {
    if (registrationRequest === request) registrationRequest = null;
  });
  // After a sign-out the device is to be removed, so its pending removal has to stay.
  assertAuthSessionCurrent(session);

  if (result.ok) {
    // This server moved the device to this account, so no removal is left to do there.
    await changePendingRemovals((all) =>
      all.filter(
        (entry) => entry.token !== token || instanceOf(entry.identity) !== instanceOf(identity),
      ),
    );
    return { state: 'registered', token };
  }

  if (result.unavailable) {
    return { state: 'unavailable', token };
  }

  return { state: 'failed', error: result.error };
}

const SIGN_OUT_UNREGISTER_TIMEOUT_MS = 5_000;

/**
 * Takes this device's notifications away from the account that has just left.
 * `endedSession` can still authenticate the request; null when the server rejected it.
 * `departing` is that account, for a token that an older build stored without its owner.
 */
export function clearPushRegistrationOnSignOut(
  endedSession: Promise<{ instanceUrl: string; accessToken: string }> | null,
  departing: Promise<string | null>,
): Promise<void> {
  const removal = removePushRegistration(endedSession, departing);
  signOutRemoval = Promise.all([signOutRemoval, removal.catch(() => undefined)]);
  return removal;
}

async function removePushRegistration(
  endedSession: Promise<{ instanceUrl: string; accessToken: string }> | null,
  departing: Promise<string | null>,
): Promise<void> {
  const registering = registrationRequest;
  const registration = await getStoredPushRegistration();
  if (registration) {
    const stored = { ...registration, identity: registration.identity ?? (await departing) };
    // Remembered first: the app can be closed before the server has answered.
    await addPendingRemoval(stored);
    await clearStoredPushToken().catch((error: unknown) => {
      console.warn('Failed to clear local push token on sign-out', error);
    });
    try {
      if (!endedSession) throw new Error('Session no longer accepted');
      const session = await endedSession;
      const registered = Promise.resolve(registering).catch(() => undefined);
      await settleWithin(registered, REGISTRATION_REQUEST_WAIT_MS);
      const unregister = () =>
        unregisterMobileDevice(stored.token, {
          timeoutMs: SIGN_OUT_UNREGISTER_TIMEOUT_MS,
          endedSession: session,
        });
      await unregister();
      if (registering && registrationRequest === registering) {
        // It is still on its way and may arrive after this removal. The request timeout ends it.
        await registered;
        await unregister();
      }
      await dropPendingRemoval(stored);
    } catch (error) {
      console.warn('Failed to unregister push device on sign-out', error);
      // The server may still know this device. Stop delivery on the device itself, which can
      // take long offline.
      await stopPushDelivery();
    }
  }
}

/**
 * Retries the removals that failed when `identity` signed out earlier. Needs its signed-in
 * session, and must not overlap with a registration of the same device:
 * PushNotificationsBootstrap runs them in turn.
 */
export async function retryPendingPushUnregistration(
  identity: string,
  session = getAuthSessionGeneration(),
): Promise<void> {
  await settleWithin(signOutRemoval, SIGN_OUT_REMOVAL_WAIT_MS);
  try {
    const removals = (await readPendingRemovals()).filter((entry) => mayBelongTo(entry, identity));
    for (const removal of removals) {
      assertAuthSessionCurrent(session);
      await unregisterMobileDevice(removal.token);
      if (removal.identity === identity) await dropPendingRemoval(removal);
      else await rememberAsked(removal, identity);
    }
  } catch (error) {
    console.warn('Retry of pending push unregistration failed, will retry again later', error);
  }
}
