import { ApiError } from '@/src/api/errors';
import * as AuthSession from 'expo-auth-session';
import Constants from 'expo-constants';
import * as WebBrowser from 'expo-web-browser';

import { APP_SCHEME, OAUTH_CLIENT_ID } from '@/src/config/env';
import { AuthFlowError } from '@/src/auth/authErrors';
import {
  assertAuthSessionCurrent,
  getAuthSessionGeneration,
  isAuthSessionCurrent,
} from '@/src/auth/authSessionGeneration';
import { COMPANION_SCOPES } from '@/src/auth/scopes';
import { saveTokens, type StoredTokens } from '@/src/auth/tokenStorage';
import { Themes } from '@/src/theme/colors';

WebBrowser.maybeCompleteAuthSession();

/** A stalled token request must not leave sign-in, or every request behind a refresh, waiting. */
const TOKEN_REQUEST_TIMEOUT_MS = 20_000;

function tokenRequestSignal(): AbortSignal | undefined {
  return typeof AbortSignal?.timeout === 'function'
    ? AbortSignal.timeout(TOKEN_REQUEST_TIMEOUT_MS)
    : undefined;
}

export type TokenResponse = {
  access_token: string;
  token_type: string;
  expires_in?: number;
  refresh_token?: string;
  scope?: string;
  refresh_token_expires_in?: number;
};

/** True when running inside Expo Go (redirect will be exp://…, not coachwatts://). */
export function isExpoGoRuntime(): boolean {
  return Constants.appOwnership === 'expo';
}

/**
 * Redirect URI that must be registered on the Official Mobile App OAuth client.
 * Standalone / dev client → coachwatts://oauth/callback
 * Expo Go → exp://HOST/--/oauth/callback (register after first run if missing)
 */
export function getRedirectUri(): string {
  return AuthSession.makeRedirectUri({
    scheme: APP_SCHEME,
    path: 'oauth/callback',
  });
}

export function assertOAuthClientConfigured(): string {
  if (!OAUTH_CLIENT_ID) {
    throw new AuthFlowError({ code: 'configuration_error', stage: 'configuration' });
  }
  return OAUTH_CLIENT_ID;
}

export type NewTokens = { accessToken: string; refreshToken: string; expiresIn: number };

/** The hosted sign-in up to its tokens. Saves nothing. */
export async function authorizeWithPkce(instanceBaseUrl: string): Promise<NewTokens> {
  const clientId = assertOAuthClientConfigured();
  const redirectUri = getRedirectUri();

  const request = new AuthSession.AuthRequest({
    clientId,
    redirectUri,
    scopes: [...COMPANION_SCOPES],
    usePKCE: true,
    responseType: AuthSession.ResponseType.Code,
    prompt: AuthSession.Prompt.Login,
  });

  try {
    await request.makeAuthUrlAsync({
      authorizationEndpoint: `${instanceBaseUrl}/api/oauth/authorize`,
    });
  } catch (cause) {
    throw new AuthFlowError({ code: 'authorization_failed', stage: 'authorization', cause });
  }

  // Keep cookies so the user can complete Coach Watts (Google) login inside the auth session.
  //
  // Theming only reaches Android here: it has no native ASWebAuthenticationSession
  // equivalent, so expo-web-browser falls back to Chrome Custom Tabs and honors
  // toolbarColor/showTitle. iOS's ASWebAuthenticationSession chrome is deliberately
  // non-themeable by Apple (anti-spoofing) — these options are silently ignored there.
  let result: AuthSession.AuthSessionResult;
  try {
    result = await request.promptAsync(
      {
        authorizationEndpoint: `${instanceBaseUrl}/api/oauth/authorize`,
      },
      {
        preferEphemeralSession: false,
        showInRecents: true,
        toolbarColor: Themes.dark.surface,
        secondaryToolbarColor: Themes.dark.surface,
        showTitle: false,
        enableDefaultShareMenuItem: false,
      },
    );
  } catch (cause) {
    throw new AuthFlowError({ code: 'authorization_failed', stage: 'authorization', cause });
  }

  if (result.type === 'dismiss' || result.type === 'cancel') {
    throw new AuthFlowError({ code: 'cancelled', stage: 'authorization' });
  }

  // expo-auth-session reports a callback with `error=…` as type `error`, not
  // `success`. Cancel on the hosted sign-in page arrives here as `access_denied`.
  if (result.type === 'error' && result.params.error === 'access_denied') {
    throw new AuthFlowError({ code: 'cancelled', stage: 'callback' });
  }

  if (result.type === 'error' && result.error?.code === 'state_mismatch') {
    throw new AuthFlowError({ code: 'invalid_callback', stage: 'callback' });
  }

  if (result.type === 'error' && result.params.error) {
    throw new AuthFlowError({
      code: 'provider_failed',
      stage: 'callback',
    });
  }

  if (result.type !== 'success') {
    throw new AuthFlowError({ code: 'authorization_failed', stage: 'authorization' });
  }

  if (!result.params.code) {
    throw new AuthFlowError({ code: 'invalid_callback', stage: 'callback' });
  }

  if (!request.codeVerifier) {
    throw new AuthFlowError({ code: 'configuration_error', stage: 'configuration' });
  }

  const token = await exchangeAuthorizationCode({
    instanceBaseUrl,
    clientId,
    code: result.params.code,
    redirectUri,
    codeVerifier: request.codeVerifier,
  });

  if (!token.refresh_token) {
    throw new AuthFlowError({ code: 'invalid_token_response', stage: 'token_exchange' });
  }

  return {
    accessToken: token.access_token,
    refreshToken: token.refresh_token,
    expiresIn: token.expires_in ?? 3600,
  };
}

export async function loginWithPkce(
  instanceBaseUrl: string,
  expectedGeneration = getAuthSessionGeneration(),
): Promise<StoredTokens> {
  // Callers bump the auth session generation before invoking this (see
  // AuthContext.signIn) so in-flight 401/refresh handlers from a prior session
  // can't clear the brand-new tokens — and so the post-flow generation check
  // doesn't chase a second, redundant bump made here.
  const tokens = await authorizeWithPkce(instanceBaseUrl);

  try {
    assertAuthSessionCurrent(expectedGeneration);
    return await saveTokens(tokens, expectedGeneration);
  } catch (cause) {
    if (!isAuthSessionCurrent(expectedGeneration)) {
      discardGrant(instanceBaseUrl, tokens.refreshToken);
      throw new AuthFlowError({ code: 'cancelled', stage: 'account_verification', cause });
    }
    throw cause;
  }
}

export async function exchangeAuthorizationCode(params: {
  instanceBaseUrl: string;
  clientId: string;
  code: string;
  redirectUri: string;
  codeVerifier: string;
}): Promise<TokenResponse> {
  let response: Response;
  try {
    response = await fetch(`${params.instanceBaseUrl}/api/oauth/token`, {
      method: 'POST',
      signal: tokenRequestSignal(),
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        grant_type: 'authorization_code',
        client_id: params.clientId,
        code: params.code,
        redirect_uri: params.redirectUri,
        code_verifier: params.codeVerifier,
      }),
    });
  } catch (cause) {
    throw new AuthFlowError({ code: 'token_exchange_failed', stage: 'token_exchange', cause });
  }

  let body: (TokenResponse & { error?: string; error_description?: string }) | undefined;
  try {
    body = (await response.json()) as TokenResponse & {
      error?: string;
      error_description?: string;
    };
  } catch (cause) {
    throw new AuthFlowError({ code: 'token_exchange_failed', stage: 'token_exchange', cause });
  }

  if (!response.ok || !body.access_token) {
    throw new AuthFlowError({
      code: response.ok ? 'invalid_token_response' : 'token_exchange_failed',
      stage: 'token_exchange',
      cause: body.error_description || body.error,
    });
  }

  return body;
}

export async function revokeRefreshToken(params: {
  instanceBaseUrl: string;
  refreshToken: string;
  timeoutMs?: number;
}): Promise<void> {
  const timeoutMs = params.timeoutMs ?? 3_000;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  let response: Response;
  try {
    const body = new URLSearchParams({
      token: params.refreshToken,
      token_type_hint: 'refresh_token',
      client_id: assertOAuthClientConfigured(),
    });
    response = await fetch(`${params.instanceBaseUrl}/api/oauth/revoke`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: body.toString(),
      signal: controller.signal,
    });
  } catch (cause) {
    throw new AuthFlowError({ code: 'revocation_failed', stage: 'revocation', cause });
  } finally {
    clearTimeout(timeout);
  }

  if (!response.ok) {
    throw new AuthFlowError({ code: 'revocation_failed', stage: 'revocation' });
  }
}

/** The server issued it, but nobody will use it. */
function discardGrant(instanceBaseUrl: string, refreshToken: string): void {
  void revokeRefreshToken({ instanceBaseUrl, refreshToken }).catch(() => undefined);
}

/** Exchanges a refresh token for new tokens. Saves nothing. */
export async function requestTokenRefresh(params: {
  instanceBaseUrl: string;
  refreshToken: string;
}): Promise<NewTokens> {
  const clientId = assertOAuthClientConfigured();

  const response = await fetch(`${params.instanceBaseUrl}/api/oauth/token`, {
    method: 'POST',
    signal: tokenRequestSignal(),
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      grant_type: 'refresh_token',
      client_id: clientId,
      refresh_token: params.refreshToken,
    }),
  });

  let body: (TokenResponse & { error?: string; error_description?: string }) | undefined;
  try {
    body = (await response.json()) as TokenResponse & {
      error?: string;
      error_description?: string;
    };
  } catch {
    // Ignore JSON parse failure if response is not JSON
  }

  if (!response.ok || !body?.access_token) {
    const message =
      body?.error_description || body?.error || 'Token refresh failed (' + response.status + ')';
    throw new ApiError(message, response.status, body);
  }

  return {
    accessToken: body.access_token,
    refreshToken: body.refresh_token ?? params.refreshToken,
    expiresIn: body.expires_in ?? 3600,
  };
}

export async function refreshAccessToken(params: {
  instanceBaseUrl: string;
  refreshToken: string;
}): Promise<StoredTokens> {
  const generation = getAuthSessionGeneration();
  const tokens = await requestTokenRefresh(params);
  try {
    if (!isAuthSessionCurrent(generation)) {
      throw new Error('Auth session changed during token refresh');
    }
    return await saveTokens(tokens, generation, params.refreshToken);
  } catch (error) {
    // The sign-out revoked the token this one replaced, which no longer reaches the new one.
    if (!isAuthSessionCurrent(generation)) {
      discardGrant(params.instanceBaseUrl, tokens.refreshToken);
    }
    throw error;
  }
}
