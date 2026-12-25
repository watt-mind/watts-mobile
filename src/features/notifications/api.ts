import { apiFetch, fetchForEndedSession } from '@/src/api/client';
import { ApiError } from '@/src/api/errors';
import { getAuthSessionGeneration, isAuthSessionCurrent } from '@/src/auth/authSessionGeneration';
import { deleteItemAsync, getItemAsync, setItemAsync } from '@/src/storage/secureStorage';

import { mapNotificationsList } from './mapNotifications';
import { DEFAULT_NOTIFICATION_PREFERENCES, normalizeNotificationPreferences } from './preferences';
import type { NotificationsInbox, NotificationPreferences, RegisterDeviceBody } from './types';

const PREFS_STORAGE_KEY = 'watts.push.preferences';

async function readErrorMessage(response: Response, fallback: string): Promise<string> {
  try {
    const body = (await response.json()) as { message?: string; statusMessage?: string };
    return body.message || body.statusMessage || fallback;
  } catch {
    return fallback;
  }
}

async function cachePreferences(
  preferences: NotificationPreferences,
  session: number,
): Promise<void> {
  if (!isAuthSessionCurrent(session)) return;
  await setItemAsync(PREFS_STORAGE_KEY, JSON.stringify(preferences));
}

/** The cache stands in for the server when it can't be reached, so it must not outlive its account. */
export async function clearCachedNotificationPreferences(): Promise<void> {
  await deleteItemAsync(PREFS_STORAGE_KEY);
}

async function readCachedPreferences(): Promise<NotificationPreferences | null> {
  const stored = await getItemAsync(PREFS_STORAGE_KEY);
  if (!stored) return null;
  try {
    return normalizeNotificationPreferences(JSON.parse(stored));
  } catch {
    return null;
  }
}

export async function fetchNotifications(
  options: { limit?: number; page?: number } = {},
): Promise<NotificationsInbox> {
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 100);
  const page = Math.max(options.page ?? 1, 1);
  const params = new URLSearchParams({
    limit: String(limit),
    page: String(page),
  });
  const response = await apiFetch(`/api/notifications?${params.toString()}`);
  if (!response.ok) {
    throw new ApiError(
      await readErrorMessage(response, `Failed to load notifications (${response.status})`),
      response.status,
    );
  }
  return mapNotificationsList(await response.json());
}

export async function markNotificationRead(id: string): Promise<void> {
  const response = await apiFetch('/api/notifications/read', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id }),
  });
  if (!response.ok) {
    throw new Error(
      await readErrorMessage(response, `Failed to mark notification read (${response.status})`),
    );
  }
}

export async function markAllNotificationsRead(): Promise<void> {
  const response = await apiFetch('/api/notifications/read', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ all: true }),
  });
  if (!response.ok) {
    throw new Error(
      await readErrorMessage(
        response,
        `Failed to mark all notifications read (${response.status})`,
      ),
    );
  }
}

export type DeviceRegistrationResult =
  | { ok: true; unavailable?: false }
  | { ok: false; unavailable: true; status: number }
  | { ok: false; unavailable: false; error: string };

export async function registerMobileDevice(
  body: RegisterDeviceBody,
): Promise<DeviceRegistrationResult> {
  const response = await apiFetch('/api/mobile/devices', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  if (response.status === 404) {
    return { ok: false, unavailable: true, status: 404 };
  }

  if (!response.ok) {
    return {
      ok: false,
      unavailable: false,
      error: await readErrorMessage(response, `Device registration failed (${response.status})`),
    };
  }

  return { ok: true };
}

/** Throws unless the server no longer has the device, so callers can keep it for a retry. */
export async function unregisterMobileDevice(
  token: string,
  options: {
    timeoutMs?: number;
    /** The session to use instead of the current one, after a sign-out. */
    endedSession?: { instanceUrl: string; accessToken: string };
  } = {},
): Promise<void> {
  const path = '/api/mobile/devices';
  const request = {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token }),
    timeoutMs: options.timeoutMs,
  };
  const response = options.endedSession
    ? await fetchForEndedSession(options.endedSession, path, request)
    : await apiFetch(path, request);

  if (response.status === 404 || response.ok) {
    return;
  }

  throw new Error(
    await readErrorMessage(response, `Device unregister failed (${response.status})`),
  );
}

/**
 * Load push prefs. Server is authoritative when GET succeeds.
 * SecureStore is a cache; on GET failure use cache then defaults.
 * 404 (old self-hosted without prefs API) falls through to cache/defaults.
 */
export async function fetchNotificationPreferences(): Promise<NotificationPreferences> {
  const session = getAuthSessionGeneration();
  try {
    const response = await apiFetch('/api/mobile/devices/preferences');
    if (response.ok) {
      const parsed = normalizeNotificationPreferences(await response.json());
      await cachePreferences(parsed, session);
      return parsed;
    }
    if (response.status !== 404) {
      console.warn(`Failed to fetch preferences (${response.status}), using cache/defaults`);
    }
  } catch (error) {
    console.warn('Failed to fetch preferences from backend, using cache/defaults:', error);
  }

  const cached = await readCachedPreferences();
  if (cached) return cached;
  return { ...DEFAULT_NOTIFICATION_PREFERENCES };
}

/**
 * Persist the changed prefs, and only those: the others may be defaults that were shown
 * because the saved ones could not be loaded. When the prefs API is reachable, PUT must succeed or this throws.
 * On 404 (prefs API missing), saves locally only for old instances.
 */
export async function updateNotificationPreferences(
  changes: Partial<NotificationPreferences>,
): Promise<NotificationPreferences> {
  const session = getAuthSessionGeneration();

  const response = await apiFetch('/api/mobile/devices/preferences', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ preferences: changes }),
  });

  if (response.ok) {
    const parsed = normalizeNotificationPreferences(await response.json());
    await cachePreferences(parsed, session);
    return parsed;
  }

  if (response.status === 404) {
    // Old instance without 364 — local-only; send path will not enforce.
    const next = normalizeNotificationPreferences({
      ...(await readCachedPreferences()),
      ...changes,
    });
    await cachePreferences(next, session);
    return next;
  }

  throw new Error(
    await readErrorMessage(
      response,
      `Failed to save notification preferences (${response.status})`,
    ),
  );
}
