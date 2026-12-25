import { ApiError, isAuthTokenInvalidationError } from '@/src/api/errors';
import {
  assertAuthSessionCurrent,
  bumpAuthSessionGeneration,
  getAuthSessionGeneration,
} from '@/src/auth/authSessionGeneration';
import { refreshAccessToken } from '@/src/auth/oauth';
import { retryRejectedRequest } from '@/src/auth/retryRejectedRequest';
import { loadTokens, type StoredTokens } from '@/src/auth/tokenStorage';
import { getInstanceUrl } from '@/src/config/instance';

export type UserInfo = {
  sub?: string;
  name?: string | null;
  email?: string | null;
  picture?: string | null;
};

type ApiFetchOptions = RequestInit & {
  skipAuth?: boolean;
  /**
   * When true, a 401 is returned as-is without attempting refresh or clearing
   * the session. Reserve this for optional capability endpoints that may still
   * be session-only on older instances (e.g. integrations status). An access token
   * that is known to have expired is still renewed before the request.
   */
  softUnauthorized?: boolean;
  /**
   * Override the default request timeout (ms). Pass a non-positive value or `Infinity`
   * to opt out of the timeout entirely (e.g. long-running streams).
   */
  timeoutMs?: number;
};

/** Default abort deadline for a JSON request — a stalled socket must not spin forever. */
export const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;
/** Multipart/FormData bodies are uploads over mobile links; they need a lot more headroom. */
export const UPLOAD_REQUEST_TIMEOUT_MS = 120_000;

function isMultipartBody(body: BodyInit | null | undefined): boolean {
  return typeof FormData !== 'undefined' && body instanceof FormData;
}

function resolveTimeoutMs(options: ApiFetchOptions): number {
  if (typeof options.timeoutMs === 'number') {
    return options.timeoutMs;
  }
  return isMultipartBody(options.body) ? UPLOAD_REQUEST_TIMEOUT_MS : DEFAULT_REQUEST_TIMEOUT_MS;
}

/**
 * Build the AbortSignal for one attempt (CW-459). A caller-supplied signal is always
 * honoured; the default timeout is composed onto it via `AbortSignal.any` when available
 * (Expo's winter runtime polyfills both `any` and `timeout` — see expo/src/winter/AbortSignal).
 * If a runtime lacks them, the caller's signal wins and the timeout is skipped rather than
 * silently discarding the caller's cancellation.
 */
function resolveRequestSignal(options: ApiFetchOptions): AbortSignal | undefined {
  const callerSignal = options.signal ?? undefined;
  const timeoutMs = resolveTimeoutMs(options);

  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0 || typeof AbortSignal?.timeout !== 'function') {
    return callerSignal;
  }

  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  if (!callerSignal) {
    return timeoutSignal;
  }
  if (typeof AbortSignal.any === 'function') {
    return AbortSignal.any([callerSignal, timeoutSignal]);
  }
  return callerSignal;
}

let refreshPromise: Promise<StoredTokens> | null = null;
let refreshPromiseGeneration = -1;
let onAuthFailure: (() => void) | null = null;

export function setAuthFailureHandler(handler: (() => void) | null) {
  onAuthFailure = handler;
}

/** Invoke the registered AuthContext failure handler (e.g. from coachChatFetch). */
export function notifyAuthFailure(): void {
  onAuthFailure?.();
}

export { bumpAuthSessionGeneration, getAuthSessionGeneration };

function resolveUrl(instanceBaseUrl: string, path: string): string {
  if (path.startsWith('http://') || path.startsWith('https://')) {
    return path;
  }
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  if (normalizedPath.startsWith('/api/')) {
    return `${instanceBaseUrl}${normalizedPath}`;
  }
  return `${instanceBaseUrl}/api${normalizedPath}`;
}

/**
 * Shared single-flight refresh — use from apiFetch and coachChatFetch to avoid parallel rotations.
 *
 * The refresh token is read from storage *inside* the single-flight closure rather than
 * being passed in by the caller (CW-458). A caller snapshot taken before the await can be
 * stale by the time the refresh actually starts: `refreshPromise` is cleared in `.finally()`
 * as soon as a concurrent refresh settles, and `refreshAccessToken` persists the rotated
 * tokens before resolving. A second refresh started with an already-consumed single-use
 * refresh token gets `invalid_grant`, which `retryRejectedRequest` would then treat as a genuine
 * invalidation and wipe the freshly-minted, valid session.
 */
export async function singleFlightRefresh(instanceBaseUrl: string): Promise<StoredTokens> {
  const generation = getAuthSessionGeneration();
  if (!refreshPromise || refreshPromiseGeneration !== generation) {
    refreshPromiseGeneration = generation;
    refreshPromise = (async () => {
      const stored = await loadTokens();
      if (!stored?.refreshToken) {
        // Treated as an invalidation by callers (isAuthTokenInvalidationError): there is
        // no credential left to recover the session with.
        throw new ApiError('No refresh token available', 401);
      }
      assertAuthSessionCurrent(generation);
      let tokens: StoredTokens;
      try {
        tokens = await refreshAccessToken({
          instanceBaseUrl,
          refreshToken: stored.refreshToken,
        });
      } catch (error) {
        // "Update access" may have replaced the rejected grant meanwhile. Then the session is fine.
        const current = isAuthTokenInvalidationError(error) ? await loadTokens() : null;
        if (!current?.refreshToken || current.refreshToken === stored.refreshToken) throw error;
        tokens = current;
      }
      if (generation !== getAuthSessionGeneration()) {
        throw new Error('Auth session changed during token refresh');
      }
      return tokens;
    })().finally(() => {
      if (refreshPromiseGeneration === generation) {
        refreshPromise = null;
      }
    });
  }
  return refreshPromise;
}

async function renewIfExpired(
  instanceBaseUrl: string,
  tokens: StoredTokens | null,
): Promise<StoredTokens | null> {
  if (!tokens?.refreshToken || !tokens.accessExpiresAt || tokens.accessExpiresAt > Date.now()) {
    return tokens;
  }
  // When it fails, the request goes out as it is. An ordinary one decides about the session.
  return singleFlightRefresh(instanceBaseUrl).catch(() => tokens);
}

/** The last requests of a session that has already left the device. Never renews anything. */
export function fetchForEndedSession(
  session: { instanceUrl: string; accessToken: string },
  path: string,
  options: ApiFetchOptions,
): Promise<Response> {
  const headers = new Headers(options.headers);
  headers.set('Accept', 'application/json');
  headers.set('Authorization', `Bearer ${session.accessToken}`);
  return fetch(resolveUrl(session.instanceUrl, path), {
    ...options,
    headers,
    signal: resolveRequestSignal(options),
  });
}

const BODY_READERS = ['json', 'text', 'blob', 'arrayBuffer'] as const;

/** The body can arrive long after the headers, so reading it asks about the session again. */
function readableInSession(response: Response, session: number): Response {
  for (const name of BODY_READERS) {
    const read: unknown = response[name];
    if (typeof read !== 'function') continue;
    const value = async () => {
      const body: unknown = await read.call(response);
      assertAuthSessionCurrent(session);
      return body;
    };
    Object.defineProperty(response, name, { value, configurable: true });
  }
  return response;
}

/**
 * Sends a request for the athlete who is signed in at the moment of the call.
 *
 * When that session ends before the answer has arrived, it fails with `AuthSessionEndedError`,
 * and so does reading the body. An operation of several steps therefore stops there: its next
 * request can't go out for the next athlete, and nothing is written to their cache. After
 * waiting for something else than a request, use `assertAuthSessionCurrent`.
 *
 * A 401 is returned as it is, because the request that ends the session gets one. Requests with
 * `skipAuth` belong to no session.
 */
export async function apiFetch(path: string, options: ApiFetchOptions = {}): Promise<Response> {
  // Capture before anything is awaited: the instance and the tokens have to belong together.
  const session = getAuthSessionGeneration();
  if (options.skipAuth) return sendRequest(path, options, session);

  let response: Response;
  try {
    response = await sendRequest(path, options, session);
  } catch (error) {
    assertAuthSessionCurrent(session);
    throw error;
  }
  if (response.status === 401) return response;
  assertAuthSessionCurrent(session);
  return readableInSession(response, session);
}

async function sendRequest(
  path: string,
  options: ApiFetchOptions,
  sessionGeneration: number,
): Promise<Response> {
  const instanceBaseUrl = await getInstanceUrl();
  if (!instanceBaseUrl) {
    throw new Error('Instance URL is not configured');
  }

  const url = resolveUrl(instanceBaseUrl, path);
  const headers = new Headers(options.headers);
  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json');
  }

  // The access token this request actually went out with. Used after a 401 to detect that a
  // concurrent request already refreshed while this one was on the wire (CW-458).
  let requestAccessToken: string | undefined;
  if (!options.skipAuth) {
    let tokens = await loadTokens();
    if (options.softUnauthorized) {
      assertAuthSessionCurrent(sessionGeneration);
      tokens = await renewIfExpired(instanceBaseUrl, tokens);
    }
    if (tokens?.accessToken) {
      requestAccessToken = tokens.accessToken;
      headers.set('Authorization', `Bearer ${tokens.accessToken}`);
    }
  }

  assertAuthSessionCurrent(sessionGeneration);

  const retryWithAccessToken = async (accessToken: string): Promise<Response> => {
    const retryHeaders = new Headers(options.headers);
    if (!retryHeaders.has('Accept')) {
      retryHeaders.set('Accept', 'application/json');
    }
    retryHeaders.set('Authorization', `Bearer ${accessToken}`);
    // Fresh signal: the retry gets its own timeout budget rather than inheriting the
    // (possibly nearly exhausted) deadline of the first attempt.
    return fetch(url, {
      ...options,
      headers: retryHeaders,
      signal: resolveRequestSignal(options),
    });
  };

  const response = await fetch(url, {
    ...options,
    headers,
    signal: resolveRequestSignal(options),
  });

  if (response.status !== 401 || options.skipAuth) {
    return response;
  }

  // Optional / capability endpoints (e.g. integrations status on older instances)
  // often return 401 for Bearer even when the session is fine. Do not refresh or
  // clear tokens — that would bounce the user to login or burn single-use refresh tokens.
  if (options.softUnauthorized) {
    return response;
  }

  if (sessionGeneration !== getAuthSessionGeneration()) {
    if (__DEV__) {
      console.warn(`[auth] Ignoring 401 on ${path}; auth session was replaced during request`);
    }
    return response;
  }

  // Sent without a session, so the answer says nothing about one.
  if (!requestAccessToken) {
    return response;
  }

  return retryRejectedRequest({
    session: sessionGeneration,
    response,
    accessToken: requestAccessToken,
    name: path,
    send: retryWithAccessToken,
    refresh: () => singleFlightRefresh(instanceBaseUrl),
    onSessionRejected: notifyAuthFailure,
  });
}

/** The signed-in account, or the owner of a token that isn't stored (yet). */
export async function fetchUserInfo(accessToken?: string): Promise<UserInfo> {
  const response = await apiFetch(
    '/api/oauth/userinfo',
    accessToken ? { skipAuth: true, headers: { Authorization: `Bearer ${accessToken}` } } : {},
  );
  if (!response.ok) {
    // Preserve the HTTP status so callers (e.g. AuthContext.bootstrap) can distinguish
    // a genuine auth failure (401/403) from a transient connectivity/server error (5xx)
    // instead of treating every userinfo failure as "session invalid".
    throw new ApiError(`userinfo failed (${response.status})`, response.status);
  }
  return (await response.json()) as UserInfo;
}
