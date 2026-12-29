import { currentLocale, t, tTerm } from '@/src/i18n';

/**
 * HTTP failure with status/body preserved for callers and Sentry.
 * Prefer throwing this from API helpers; map to user copy via {@link friendlyError}.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly body?: unknown;

  constructor(message: string, status: number, body?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.body = body;
  }
}

/** The status a request failed with, or undefined when there was no answer. */
export function httpStatus(err: unknown): number | undefined {
  if (err instanceof ApiError) return err.status;
  if (
    typeof err === 'object' &&
    err !== null &&
    'status' in err &&
    typeof (err as { status: unknown }).status === 'number'
  ) {
    return (err as { status: number }).status;
  }
  return undefined;
}

function isConnectivityError(err: unknown): boolean {
  if (err instanceof TypeError) return true;
  if (!(err instanceof Error)) return false;
  const msg = err.message.toLowerCase();
  return (
    msg.includes('network request failed') ||
    msg.includes('failed to fetch') ||
    // expo/fetch, which wraps every native transport failure as `fetch failed: <reason>`.
    msg.includes('fetch failed') ||
    msg.includes('network error')
  );
}

function isTimeoutError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  if (err.name === 'AbortError') return true;
  const msg = err.message.toLowerCase();
  return msg.includes('timeout') || msg.includes('timed out') || msg.includes('aborted');
}

/**
 * True when an error's `message` is already end-user copy, flagged by the
 * thrower via `userFacing: true` (see `InstanceTransportError` in
 * `src/config/instanceTransport.ts`). Without this, an actionable refusal —
 * "this server must use https://" — would be replaced by a caller's generic
 * fallback and the user would never learn what to fix.
 */
function isUserFacingError(err: unknown): boolean {
  return (
    err instanceof Error &&
    (err as { userFacing?: unknown }).userFacing === true &&
    err.message.trim() !== ''
  );
}

/**
 * The server ends quota messages with "Upgrade your plan for higher limits."
 * Upgrades are offered only by the quota card, and only when this build sells them.
 */
function withoutUpgradePitch(message: string): string {
  return message
    .split(/(?<=[.!?])\s+/)
    .filter((sentence) => !/\bupgrad/i.test(sentence))
    .join(' ')
    .trim();
}

/**
 * Map a thrown error to human copy for UI. Keeps raw errors intact for Sentry.
 */
export function friendlyError(err: unknown, fallback: string): string {
  if (isUserFacingError(err)) {
    return (err as Error).message;
  }

  const status = httpStatus(err);
  if (status === 409 && err instanceof Error) {
    if (
      err.message === 'This session has changed. Check the current schedule and try again.' ||
      err.message ===
        'This workout was rescheduled in the meantime. Check its new time and try again.'
    )
      return t('This session has changed. Check the current schedule and try again.');
    if (err.message === 'A calendar note cannot be completed or skipped.')
      return t('A calendar note cannot be completed or skipped.');
  }
  if (status !== undefined) {
    if (status === 401 || status === 403) {
      return t('Session expired — sign in again');
    }
    if (status === 404) {
      return t('Not found on your Coach Watts instance');
    }
    if (status === 429) {
      return (
        (err instanceof Error && withoutUpgradePitch(err.message)) ||
        t('Limit reached — try again later')
      );
    }
    if (status >= 500) {
      return t('Server error ({status}) — try again shortly', { status });
    }
  }

  if (isConnectivityError(err)) {
    return t("Can't reach your Coach Watts instance — check your connection");
  }

  if (isTimeoutError(err)) {
    return t('Request timed out — try again');
  }

  return fallback;
}

/**
 * `friendlyError`, except that a refusal in which the server says what is wrong shows that. The
 * server writes English, so in another language only a sentence that the app can translate.
 */
export function refusalMessage(err: unknown, fallback: string): string {
  const reason = err instanceof Error ? err.message.trim() : '';
  const isRefusal = [400, 409, 422].includes(httpStatus(err) ?? 0);
  if (isRefusal && /\s.*[.!?]$/.test(reason)) {
    const translated = tTerm(reason);
    if (currentLocale() === 'en' || translated !== reason) return translated;
  }
  return friendlyError(err, fallback);
}

/**
 * Returns true if an error from token refresh indicates explicit unrecoverable token invalidation
 * (HTTP 400 Bad Request or HTTP 401 Unauthorized from the OAuth token endpoint).
 * Network errors (TypeError) and server errors (HTTP 5xx) return false.
 */
export function isAuthTokenInvalidationError(err: unknown): boolean {
  const status = httpStatus(err);
  return status === 400 || status === 401;
}

/**
 * Returns true if an error indicates the instance/network is temporarily unreachable
 * (offline, DNS failure, request timeout, or HTTP 5xx) rather than a genuine auth failure.
 * Used to avoid treating transient connectivity blips as "this session is invalid" —
 * e.g. a bootstrap userinfo fetch that fails because the device is offline should not
 * be conflated with a definitive 401/403 that indicates the session itself was rejected.
 */
export function isReachabilityError(err: unknown): boolean {
  const status = httpStatus(err);
  if (status !== undefined) {
    return status >= 500;
  }
  return isConnectivityError(err) || isTimeoutError(err);
}

/**
 * True only when the server definitively turned this account or credential away. Everything
 * else (offline, rate limit, a gateway answering with HTML) says nothing about the session.
 */
export function isAuthRejection(err: unknown): boolean {
  return isAuthTokenInvalidationError(err) || httpStatus(err) === 403;
}
