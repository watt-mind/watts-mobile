import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import * as Linking from 'expo-linking';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import { fetchUserInfo, setAuthFailureHandler, type UserInfo } from '@/src/api/client';
import { friendlyError, isAuthRejection } from '@/src/api/errors';
import { clearLocalAccountData, endRemoteSession } from '@/src/auth/accountTeardown';
import {
  bumpAuthSessionGeneration,
  getAuthSessionGeneration,
  isAuthSessionCurrent,
} from '@/src/auth/authSessionGeneration';
import { applyE2eAuthSeed, applyPendingE2eLogin, isE2eAuthEnabled } from '@/src/auth/e2eAuth';
import { parseE2eLoginDeepLink } from '@/src/auth/e2eLoginDeepLink';
import { AuthFlowError } from '@/src/auth/authErrors';
import { loginWithPkce } from '@/src/auth/oauth';
import { loadPendingE2eLogin, setPendingE2eLogin } from '@/src/auth/pendingE2eLogin';
import { retryUntilUnmounted } from '@/src/auth/retryUntilUnmounted';
import { teardownSessionCaches } from '@/src/auth/sessionTeardown';
import { clearTokens, loadTokens, takeTokens } from '@/src/auth/tokenStorage';
import { updateAccess as updateAccountAccess } from '@/src/auth/updateAccess';
import { clearPendingReturnPath } from '@/src/linking/pendingReturnPath';
import { reportAuthFailure, trackAuthStage } from '@/src/features/auth/analytics';
import {
  getDefaultInstanceUrl,
  getInstanceUrl,
  normalizeInstanceUrl,
  setInstanceUrl,
  validateInstanceReachability,
} from '@/src/config/instance';
import { wireQueryConnectivity } from '@/src/query/connectivity';
import { createAppQueryClient } from '@/src/query/queryClient';
import {
  clearPersistedQueryCache,
  queryPersister,
  removeLegacyPersistedCache,
  shouldDehydratePersistedQuery,
} from '@/src/query/persist';
import { setSentryInstance } from '@/src/lib/sentryScrub';
import { currentLocale, t } from '@/src/i18n';

wireQueryConnectivity();

type AuthStatus = 'loading' | 'needs_instance' | 'needs_login' | 'authenticated';

type AuthContextValue = {
  status: AuthStatus;
  instanceUrl: string | null;
  user: UserInfo | null;
  error: string | null;
  defaultInstanceUrl: string;
  saveInstance: (url: string) => Promise<void>;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
  /** Sign in again as the same account for new permissions, without losing local data. */
  updateAccess: () => Promise<void>;
  clearError: () => void;
  refreshUser: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

const queryClient = createAppQueryClient();
void removeLegacyPersistedCache().catch(() => undefined);

/**
 * Every identity transition (sign-out, rejected session, instance switch, a
 * new login) removes the previous athlete's data through the one routine. The
 * query caches keep their own cancel → memory → disk ordering: see
 * `sessionTeardown.ts` for why wiping disk first leaks data across a cold launch.
 */
async function runTeardown(): Promise<void> {
  // A response that arrives now would put the previous athlete back on the widget.
  await queryClient.cancelQueries();
  await clearLocalAccountData();
  await teardownSessionCaches({
    cancelQueries: () => queryClient.cancelQueries(),
    clearMemoryCache: () => queryClient.clear(),
    clearPersistedCache: () => clearPersistedQueryCache(),
  });
}

let runningTeardown: Promise<void> = Promise.resolve();

/**
 * One at a time: a sign-in waits for a teardown still running in the background, which
 * would otherwise remove the new athlete's data. Never rejects.
 */
function teardownAccount(): Promise<void> {
  runningTeardown = runningTeardown.then(runTeardown);
  return runningTeardown;
}

/**
 * Ends the session on this device. The order is what keeps athletes apart:
 *
 *   1. The generation goes up before anything is awaited, so whatever is still running for
 *      the departing athlete can no longer send, save or show anything (see
 *      `authSessionGeneration.ts`).
 *   2. The tokens leave the storage, which signs the device out, with or without a connection.
 *   3. The server is told with those tokens, and nobody waits for that.
 *
 * The local data follows in `teardownAccount`.
 */
async function endSession(instanceUrl: string | null): Promise<void> {
  bumpAuthSessionGeneration();
  const tokens = await takeTokens();
  void endRemoteSession(instanceUrl && tokens ? { instanceUrl, tokens } : null);
}

/** An older transition ends quietly when a newer one took its place. */
function supersededError(): AuthFlowError {
  return new AuthFlowError({ code: 'cancelled', stage: 'account_verification' });
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [instanceUrl, setInstanceUrlState] = useState<string | null>(null);
  const [user, setUser] = useState<UserInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setSentryInstance(instanceUrl), [instanceUrl]);

  /** The server doesn't accept the session anymore, which ends it as much as a sign-out does. */
  const onSessionRejected = useCallback(() => {
    bumpAuthSessionGeneration();
    void clearTokens();
    setUser(null);
    setStatus((current) => (current === 'needs_instance' ? current : 'needs_login'));
    void endRemoteSession(null);
    void teardownAccount();
  }, []);

  const bootstrap = useCallback(async () => {
    setStatus('loading');
    try {
      // Deep-link fixture login (Maestro) first; env seed remains a CI fallback.
      let e2eSeed: Awaited<ReturnType<typeof applyPendingE2eLogin>> = null;
      try {
        e2eSeed = (await applyPendingE2eLogin()) ?? (await applyE2eAuthSeed());
      } catch (err) {
        setUser(null);
        setError(err instanceof Error ? `E2E login: ${err.message}` : 'E2E login failed');
        setStatus('needs_login');
        return;
      }

      if (e2eSeed) {
        setInstanceUrlState(e2eSeed.instanceUrl);
        try {
          const info = await fetchUserInfo();
          setUser(info);
          setError(null);
          setStatus('authenticated');
        } catch (err) {
          if (!isAuthRejection(err)) {
            // Transient connectivity/server error — keep the seeded session and Health
            // Sync state intact rather than treating a network blip as a login failure.
            setError(friendlyError(err, 'Could not verify E2E session — check your connection'));
            setStatus('authenticated');
          } else {
            await teardownAccount();
            setUser(null);
            setError(
              err instanceof Error
                ? `E2E userinfo: ${err.message}`
                : 'E2E auth seed failed — check token and instance URL',
            );
            setStatus('needs_login');
          }
        }
        return;
      }

      let storedInstance = await getInstanceUrl();
      if (!storedInstance) {
        const defaultUrl = getDefaultInstanceUrl();
        await setInstanceUrl(defaultUrl);
        storedInstance = defaultUrl;
      }
      setInstanceUrlState(storedInstance);

      const tokens = await loadTokens();
      if (!tokens?.accessToken) {
        setStatus('needs_login');
        return;
      }

      const generation = getAuthSessionGeneration();
      try {
        const info = await fetchUserInfo();
        setUser(info);
        setError(null);
        setStatus('authenticated');
      } catch (err) {
        // A rejected token has already ended the session, see `setAuthFailureHandler`.
        if (!isAuthSessionCurrent(generation)) return;
        if (!isAuthRejection(err)) {
          // Offline/DNS/5xx/rate limit while checking the existing session: the tokens are
          // still valid as far as we know, so keep the user signed in and leave their local
          // data untouched. Only a definitive rejection below signs the user out.
          setError(
            friendlyError(err, t("Can't reach your Coach Watts instance — check your connection")),
          );
          setStatus('authenticated');
        } else {
          onSessionRejected();
        }
      }
    } catch (err) {
      setError(friendlyError(err, t('Failed to start app')));
      setStatus('needs_instance');
    }
  }, [onSessionRejected]);

  useEffect(() => {
    const initialBootstrap = setTimeout(() => void bootstrap(), 0);
    return () => clearTimeout(initialBootstrap);
  }, [bootstrap]);

  // Maestro openLink often lands after the first bootstrap finished on the login screen.
  // +native-intent stores pending e2e login; re-bootstrap when it appears.
  const e2eWakeBusy = useRef(false);
  useEffect(() => {
    if (!isE2eAuthEnabled()) return;
    if (status === 'authenticated' || status === 'loading') return;

    async function wakeIfPendingE2eLogin() {
      if (e2eWakeBusy.current) return;
      const pending = await loadPendingE2eLogin();
      if (!pending) return;
      e2eWakeBusy.current = true;
      try {
        await bootstrap();
      } finally {
        e2eWakeBusy.current = false;
      }
    }

    async function onUrl(url: string) {
      const parsed = parseE2eLoginDeepLink(url);
      if (parsed) {
        await setPendingE2eLogin(parsed);
      }
      await wakeIfPendingE2eLogin();
    }

    const sub = Linking.addEventListener('url', ({ url }) => {
      void onUrl(url);
    });
    const poll = setInterval(() => {
      void wakeIfPendingE2eLogin();
    }, 400);
    const stopPoll = setTimeout(() => clearInterval(poll), 15_000);
    void wakeIfPendingE2eLogin();

    return () => {
      sub.remove();
      clearInterval(poll);
      clearTimeout(stopPoll);
    };
  }, [bootstrap, status]);

  useEffect(() => {
    setAuthFailureHandler(onSessionRejected);
    return () => setAuthFailureHandler(null);
  }, [onSessionRejected]);

  const saveInstance = useCallback(
    async (url: string) => {
      setError(null);
      const generation = getAuthSessionGeneration();
      await validateInstanceReachability(url);
      const previous = instanceUrl ?? (await getInstanceUrl());
      const normalized = normalizeInstanceUrl(url);
      // A sign-in, a sign-out or another switch took effect meanwhile, and is newer.
      if (!isAuthSessionCurrent(generation)) return;
      if (previous && previous !== normalized) {
        await endSession(previous);
        setUser(null);
        await teardownAccount();
        await setInstanceUrl(normalized);
        // Again: a sign-in that started during the switch belongs to the previous instance.
        bumpAuthSessionGeneration();
        await clearTokens();
      } else {
        await setInstanceUrl(normalized);
      }
      setInstanceUrlState(normalized);
      setStatus('needs_login');
    },
    [instanceUrl],
  );

  const signIn = useCallback(async () => {
    setError(null);
    const startedIn = getAuthSessionGeneration();
    const instance = instanceUrl ?? (await getInstanceUrl());
    if (!instance) {
      setStatus('needs_instance');
      throw new Error('Configure an instance URL first');
    }

    try {
      await validateInstanceReachability(instance);
    } catch (cause) {
      const authError = new AuthFlowError({
        code: 'instance_unreachable',
        stage: 'instance',
        cause,
      });
      reportAuthFailure(authError, instance);
      throw authError;
    }
    const pendingTokens = await loadTokens();
    // The check can take long. Someone may have switched the instance or signed in meanwhile.
    if (!isAuthSessionCurrent(startedIn)) throw supersededError();
    if (pendingTokens?.accessToken) {
      try {
        const pendingInfo = await fetchUserInfo();
        if (!pendingInfo.sub?.trim()) {
          throw new AuthFlowError({
            code: 'account_verification_rejected',
            stage: 'account_verification',
          });
        }
        if (!isAuthSessionCurrent(startedIn)) return;
        setUser(pendingInfo);
        setStatus('authenticated');
        trackAuthStage('session_resumed', { stage: 'account_verification', instanceUrl: instance });
        return;
      } catch (cause) {
        if (!(cause instanceof AuthFlowError) && !isAuthRejection(cause)) {
          if (!isAuthSessionCurrent(startedIn)) throw supersededError();
          const authError = new AuthFlowError({
            code: 'account_verification_unavailable',
            stage: 'account_verification',
            cause,
          });
          reportAuthFailure(authError, instance);
          throw authError;
        }
        await clearTokens(startedIn);
      }
      // A rejection moves the generation as well, so ask for the instance itself.
      if ((await getInstanceUrl()) !== instance) throw supersededError();
    }

    // Invalidate stale 401/refresh handlers before opening the browser. The new tokens may
    // belong to someone else and are saved before we know who, so nothing local stays.
    const generation = bumpAuthSessionGeneration();
    await teardownAccount();
    try {
      trackAuthStage('authorization_started', { stage: 'authorization', instanceUrl: instance });
      await loginWithPkce(instance, generation);
    } catch (error) {
      reportAuthFailure(error, instance);
      throw error;
    }

    if (!isAuthSessionCurrent(generation)) throw supersededError();
    let info: UserInfo;
    try {
      info = await fetchUserInfo();
      if (!info.sub?.trim()) {
        throw new AuthFlowError({
          code: 'account_verification_rejected',
          stage: 'account_verification',
        });
      }
    } catch (cause) {
      if (!(cause instanceof AuthFlowError) && !isAuthRejection(cause)) {
        if (!isAuthSessionCurrent(generation)) throw supersededError();
        const authError = new AuthFlowError({
          code: 'account_verification_unavailable',
          stage: 'account_verification',
          cause,
        });
        reportAuthFailure(authError, instance);
        throw authError;
      }
      await clearTokens(generation);
      const authError =
        cause instanceof AuthFlowError
          ? cause
          : new AuthFlowError({
              code: 'account_verification_rejected',
              stage: 'account_verification',
              cause,
            });
      reportAuthFailure(authError, instance);
      throw authError;
    }
    if (!isAuthSessionCurrent(generation)) {
      // A sign-out (or another sign-in) happened while this OAuth flow was in
      // flight. That newer state transition already won — don't resurrect this
      // stale session by overwriting it.
      return;
    }
    setUser(info);
    setStatus('authenticated');
    trackAuthStage('authentication_completed', {
      stage: 'account_verification',
      instanceUrl: instance,
    });
  }, [instanceUrl]);

  const signOut = useCallback(async () => {
    await endSession(instanceUrl);
    // Can wait for a health upload. The next sign-in waits for it, this athlete doesn't have to.
    // Queued before the login screen appears, so that no sign-in can get ahead of it.
    void teardownAccount();
    // Not part of the teardown: a sign-in runs that too, and has to return to this page after.
    const returnPathCleared = clearPendingReturnPath().catch(() => undefined);
    setUser(null);
    setStatus(instanceUrl ? 'needs_login' : 'needs_instance');
    await returnPathCleared;
  }, [instanceUrl]);

  const updateAccess = useCallback(async () => {
    if (!instanceUrl) throw new Error('Configure an instance URL first');
    const current = user ?? (await fetchUserInfo());
    await updateAccountAccess(instanceUrl, current.sub);
  }, [instanceUrl, user]);

  const refreshUser = useCallback(async () => {
    const generation = getAuthSessionGeneration();
    try {
      const info = await fetchUserInfo();
      if (!isAuthSessionCurrent(generation)) return;
      setUser(info);
      setError(null);
    } catch (error) {
      // A deactivated account is refused here with a token that is still valid.
      if (isAuthRejection(error) && isAuthSessionCurrent(generation)) onSessionRejected();
      throw error;
    }
  }, [onSessionRejected]);

  // A start without a connection keeps the session but doesn't know the account.
  // Keep asking until it does: activation and the AI permission depend on it.
  const accountUnknown = status === 'authenticated' && !user;
  useEffect(() => {
    if (!accountUnknown) return;
    return retryUntilUnmounted(() => {
      refreshUser().catch(() => {
        /* the next attempt follows */
      });
    });
  }, [accountUnknown, refreshUser]);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      instanceUrl,
      user,
      error,
      defaultInstanceUrl: getDefaultInstanceUrl(),
      saveInstance,
      signIn,
      signOut,
      updateAccess,
      clearError: () => setError(null),
      refreshUser,
    }),
    [status, instanceUrl, user, error, saveInstance, signIn, signOut, updateAccess, refreshUser],
  );

  return (
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={{
        persister: queryPersister,
        maxAge: 1000 * 60 * 60 * 24 * 7,
        // Cached screens hold translated texts, so another language starts without them.
        buster: currentLocale() === 'en' ? '' : currentLocale(),
        dehydrateOptions: {
          shouldDehydrateQuery: shouldDehydratePersistedQuery,
        },
      }}
    >
      <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
    </PersistQueryClientProvider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
