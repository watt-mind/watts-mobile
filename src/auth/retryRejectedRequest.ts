import { isAuthTokenInvalidationError } from '@/src/api/errors';
import { assertAuthSessionCurrent, isAuthSessionCurrent } from '@/src/auth/authSessionGeneration';
import { clearTokens, loadTokens, type StoredTokens } from '@/src/auth/tokenStorage';

type RejectedRequest = {
  /** The generation the request was started in. */
  session: number;
  response: Response;
  /** The access token that the server answered with this 401. */
  accessToken: string;
  /** For the log. */
  name: string;
  send: (accessToken: string) => Promise<Response>;
  refresh: () => Promise<StoredTokens>;
  /** The session is over, and its tokens are off the device. */
  onSessionRejected: () => void;
};

/**
 * What to do about a 401: send the request again with newer tokens, or end the session. Only
 * the rejection of the tokens that are stored right now ends it. Others may have been replaced
 * while the request was on its way, by a refresh or by "Update access" (CW-458).
 */
export async function retryRejectedRequest(request: RejectedRequest): Promise<Response> {
  const { session, name, send } = request;
  let { response, accessToken: rejected } = request;
  let refreshed = false;

  const endSession = async (reason: string): Promise<boolean> => {
    if ((await clearTokens(session, rejected)) === false) return false;
    // A newer sign-in or a sign-out took over during the removal.
    if (!isAuthSessionCurrent(session)) return true;
    if (__DEV__) console.warn(`[auth] Session ended: ${reason} (${name})`);
    request.onSessionRejected();
    return true;
  };

  for (;;) {
    const stored = await loadTokens();
    assertAuthSessionCurrent(session);

    let next: string;
    if (stored?.accessToken && stored.accessToken !== rejected) {
      next = stored.accessToken;
    } else if (stored?.refreshToken && !refreshed) {
      refreshed = true;
      try {
        next = (await request.refresh()).accessToken;
      } catch (error) {
        // Offline or a failing server says nothing about the session, and neither does the 401
        // anymore. The caller needs the actual reason (CW-135, CW-460).
        if (!isAuthTokenInvalidationError(error)) throw error;
        if (await endSession('refresh token rejected')) return response;
        continue;
      }
    } else {
      if (await endSession(refreshed ? '401 after refresh' : '401 without refresh token')) {
        return response;
      }
      continue;
    }

    assertAuthSessionCurrent(session);
    response = await send(next);
    if (response.status !== 401) return response;
    rejected = next;
  }
}
