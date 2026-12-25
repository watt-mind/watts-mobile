import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { deleteItemAsync, getItemAsync, setItemAsync } from '@/src/test/mocks/secure-storage';

const A = 'https://a.example.com';
const B = 'https://b.example.com';

const { oauth, order } = vi.hoisted(() => ({
  oauth: { prompt: vi.fn(async () => ({ type: 'success', params: { code: 'code' } })) },
  order: [] as string[],
}));
vi.mock('expo-auth-session', () => ({
  AuthRequest: class {
    codeVerifier = 'verifier';
    makeAuthUrlAsync = async () => 'url';
    promptAsync = oauth.prompt;
  },
  ResponseType: { Code: 'code' },
  Prompt: { Login: 'login' },
  makeRedirectUri: () => 'coachwatts://oauth/callback',
}));
vi.mock('expo-web-browser', () => ({ maybeCompleteAuthSession: vi.fn() }));
vi.mock('expo-linking', () => ({ addEventListener: () => ({ remove: () => {} }) }));
vi.mock('expo-crypto', () => import('@/src/test/mocks/expo-crypto-aes'));
vi.mock('expo-notifications', () => ({
  dismissAllNotificationsAsync: vi.fn(),
  setBadgeCountAsync: vi.fn(),
  clearLastNotificationResponseAsync: vi.fn(),
}));
vi.mock('@sentry/react-native', () => ({ addBreadcrumb: vi.fn(), captureException: vi.fn() }));
vi.mock('@/src/storage/secureStorage', () => import('@/src/test/mocks/secure-storage'));
vi.mock('@/src/config/env', () => ({
  APP_SCHEME: 'coachwatts',
  OAUTH_CLIENT_ID: 'client',
  DEFAULT_INSTANCE_URL: 'https://coachwatts.com',
  E2E_AUTH_ENABLED: false,
}));
vi.mock('@/src/query/connectivity', () => ({ wireQueryConnectivity: vi.fn() }));
vi.mock('@/src/features/health/clearOnSignOut', () => ({ clearHealthSyncOnSignOut: vi.fn() }));
vi.mock('@/src/features/today/syncTodayWidget', () => ({ clearTodayWidget: vi.fn() }));
vi.mock('@/src/features/coach/sessionDiscussStore', () => ({ clearSessionDiscuss: vi.fn() }));
vi.mock('@/src/features/notifications/pushRegistration', () => ({
  clearPushRegistrationOnSignOut: vi.fn(async () => {
    order.push('push removal');
  }),
}));

import { apiFetch } from '@/src/api/client';
import { AuthProvider, useAuth } from '@/src/auth/AuthContext';
import { loadLastIdentity, rememberIdentity } from '@/src/features/ai-consent/aiConsent';

type Handler = (url: string, init?: RequestInit) => Promise<Response> | Response;
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const bearer = (init?: RequestInit) => new Headers(init?.headers).get('Authorization');

function serve(handler: Handler) {
  const fetchMock = vi.fn(async (input: unknown, init?: RequestInit) =>
    handler(String(input), init),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

async function storeSession(instance: string, tokens?: { expired?: boolean }) {
  for (const key of ['cw.accessToken', 'cw.refreshToken', 'cw.accessExpiresAt']) {
    await deleteItemAsync(key);
  }
  await setItemAsync('cw.instanceBaseUrl', instance);
  if (!tokens) return;
  await setItemAsync('cw.accessToken', 'access-a');
  await setItemAsync('cw.refreshToken', 'refresh-a');
  await setItemAsync('cw.accessExpiresAt', String(Date.now() + (tokens.expired ? -1 : 60_000)));
}

async function start(status: string) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <AuthProvider>{children}</AuthProvider>
  );
  const { result } = renderHook(() => useAuth(), { wrapper });
  await waitFor(() => expect(result.current.status).toBe(status));
  return result;
}

beforeEach(() => {
  order.length = 0;
});

describe('switching the instance during a sign-in', () => {
  it('gives up the sign-in, and no token reaches the other instance', async () => {
    await storeSession(A);
    let reachable!: () => void;
    const slowCheck = new Promise<void>((resolve) => (reachable = resolve));
    const fetchMock = serve(async (url) => {
      if (url === `${A}/api/oauth/public-apps`) await slowCheck;
      return reply(url.endsWith('/token') ? { access_token: 'a', refresh_token: 'r' } : {});
    });
    const auth = await start('needs_login');

    let signIn!: Promise<unknown>;
    act(() => {
      signIn = auth.current.signIn().catch((error: unknown) => error);
    });
    await act(() => auth.current.saveInstance(B));
    reachable();
    await act(async () => {
      expect(await signIn).toMatchObject({ code: 'cancelled' });
    });

    expect(oauth.prompt).not.toHaveBeenCalled();
    expect(fetchMock.mock.calls.filter(([, init]) => bearer(init))).toEqual([]);
    expect(auth.current).toMatchObject({ status: 'needs_login', instanceUrl: B });
  });

  it('gives it up as well when the browser is open already', async () => {
    await storeSession(A);
    let finishBrowser!: () => void;
    oauth.prompt.mockImplementationOnce(async () => {
      await new Promise<void>((resolve) => (finishBrowser = resolve));
      return { type: 'success', params: { code: 'code' } };
    });
    const fetchMock = serve((url) =>
      reply(url.endsWith('/token') ? { access_token: 'a', refresh_token: 'r' } : {}),
    );
    const auth = await start('needs_login');

    let signIn!: Promise<unknown>;
    act(() => {
      signIn = auth.current.signIn().catch((error: unknown) => error);
    });
    await waitFor(() => expect(finishBrowser).toBeDefined());
    await act(() => auth.current.saveInstance(B));
    finishBrowser();
    await act(async () => {
      expect(await signIn).toMatchObject({ code: 'cancelled' });
    });

    expect(fetchMock.mock.calls.filter(([, init]) => bearer(init))).toEqual([]);
    expect(await getItemAsync('cw.accessToken')).toBeNull();
  });
});

describe('signing out', () => {
  it('leaves no session behind when a request renews the token meanwhile', async () => {
    await storeSession(A, { expired: true });
    let refreshed!: () => void;
    const slowRefresh = new Promise<void>((resolve) => (refreshed = resolve));
    let refreshes = 0;
    serve(async (url, init) => {
      if (url.endsWith('/userinfo')) return reply({ sub: 'athlete-a' });
      if (url.endsWith('/revoke')) return reply({}, 503);
      if (url.endsWith('/token')) {
        refreshes += 1;
        if (refreshes === 1) await slowRefresh;
        return reply({ access_token: 'access-2', refresh_token: 'refresh-2', expires_in: 60 });
      }
      return reply({}, bearer(init) === 'Bearer access-2' ? 200 : 401);
    });
    const auth = await start('authenticated');

    const request = apiFetch('/api/today').catch((error: unknown) => error);
    await waitFor(() => expect(refreshes).toBe(1));
    await act(() => auth.current.signOut());
    refreshed();
    await act(async () => void (await request));

    expect(auth.current).toMatchObject({ status: 'needs_login', user: null });
    expect(await getItemAsync('cw.accessToken')).toBeNull();
    expect(await getItemAsync('cw.refreshToken')).toBeNull();
  });

  it('cannot be undone by a request that starts while the grant is revoked', async () => {
    await storeSession(A, { expired: true });
    let revoked = false;
    serve(async (url, init) => {
      if (url.endsWith('/userinfo')) return reply({ sub: 'athlete-a' });
      if (url.endsWith('/token')) {
        return reply({ access_token: 'access-2', refresh_token: 'refresh-2', expires_in: 60 });
      }
      if (url.endsWith('/revoke')) {
        await apiFetch('/api/today').catch(() => undefined);
        revoked = true;
        return reply({}, 503);
      }
      return reply({}, bearer(init) === 'Bearer access-2' ? 200 : 401);
    });
    const auth = await start('authenticated');

    await act(() => auth.current.signOut());
    await waitFor(() => expect(revoked).toBe(true));
    await act(async () => {});

    expect(auth.current.status).toBe('needs_login');
    expect(await getItemAsync('cw.accessToken')).toBeNull();
    expect(await getItemAsync('cw.refreshToken')).toBeNull();
  });

  it('does not wait for the server, which removes the device before the grant', async () => {
    await storeSession(A, {});
    serve((url) => {
      if (url.endsWith('/userinfo')) return reply({ sub: 'athlete-a' });
      order.push('revocation');
      return new Promise<Response>(() => {});
    });
    const auth = await start('authenticated');

    await act(() => auth.current.signOut());
    expect(auth.current.status).toBe('needs_login');
    expect(await getItemAsync('cw.accessToken')).toBeNull();
    await waitFor(() => expect(order).toEqual(['push removal', 'revocation']));
  });
});

it('clears the data of the athlete before the next one is in', async () => {
  await storeSession(A, {});
  serve((url, init) => {
    if (url.endsWith('/token')) {
      return reply({ access_token: 'access-b', refresh_token: 'refresh-b', expires_in: 60 });
    }
    if (url.endsWith('/userinfo')) {
      return reply({ sub: bearer(init) === 'Bearer access-b' ? 'athlete-b' : 'athlete-a' });
    }
    return reply({});
  });
  const auth = await start('authenticated');
  // The path of a stored link takes its time to be removed.
  let removed!: () => void;
  const slow = new Promise<void>((resolve) => (removed = resolve));
  const { deleteItemAsync: remove } = await import('@/src/storage/secureStorage');
  const original = vi.mocked(remove).getMockImplementation()!;
  vi.mocked(remove).mockImplementation(async (key: string) => {
    if (key === 'pending_deep_link_href') await slow;
    return original(key);
  });

  try {
    let signOut!: Promise<void>;
    act(() => {
      signOut = auth.current.signOut();
    });
    await waitFor(() => expect(auth.current.status).toBe('needs_login'));
    await act(() => auth.current.signIn());
    expect(auth.current.user).toEqual({ sub: 'athlete-b' });
    await rememberIdentity(`${A}|athlete-b`);
    removed();
    await act(() => signOut);
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(await loadLastIdentity(A)).toBe(`${A}|athlete-b`);
  } finally {
    vi.mocked(remove).mockImplementation(original);
  }
});

describe('a start without a connection', () => {
  it('ends the session when the server turns the account down later', async () => {
    await storeSession(A, {});
    let online = false;
    serve(() => {
      if (!online) throw new TypeError('Network request failed');
      return reply({ message: 'Account deactivated' }, 403);
    });
    const auth = await start('authenticated');
    expect(auth.current.user).toBeNull();

    online = true;
    await act(async () => {
      await expect(auth.current.refreshUser()).rejects.toMatchObject({ status: 403 });
    });
    expect(auth.current.status).toBe('needs_login');
    expect(await getItemAsync('cw.accessToken')).toBeNull();
  });
});
