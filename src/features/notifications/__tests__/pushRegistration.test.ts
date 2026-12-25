import { beforeEach, describe, expect, it, vi } from 'vitest';

import { bumpAuthSessionGeneration } from '@/src/auth/authSessionGeneration';

import {
  clearPushRegistrationOnSignOut,
  registerPushForAuthenticatedSession,
  retryPendingPushUnregistration,
} from '../pushRegistration';

const store = new Map<string, string>();

vi.mock('@/src/storage/secureStorage', () => ({
  getItemAsync: vi.fn(async (key: string) => store.get(key) ?? null),
  setItemAsync: vi.fn(async (key: string, value: string) => {
    store.set(key, value);
  }),
  deleteItemAsync: vi.fn(async (key: string) => {
    store.delete(key);
  }),
}));

const registerMobileDevice = vi.fn();
const unregisterMobileDevice = vi.fn();
const stopPushDelivery = vi.fn();

vi.mock('../api', () => ({
  registerMobileDevice: (...args: unknown[]) => registerMobileDevice(...args),
  unregisterMobileDevice: (...args: unknown[]) => unregisterMobileDevice(...args),
}));

// pushToken.ts pulls in expo-notifications, which isn't safe to import under the node
// test environment. It's a thin wrapper over the stored token, mirrored here.
const PUSH_TOKEN_KEY = 'watts.push.expoToken';
const OWNER_KEY = 'watts.push.expoTokenOwner';
let acquire = async () => 'tok';
vi.mock('../pushToken', () => ({
  acquireExpoPushToken: () => acquire(),
  getStoredPushRegistration: async () => {
    const token = store.get(PUSH_TOKEN_KEY);
    return token ? { token, identity: store.get(OWNER_KEY) ?? null } : null;
  },
  storePushToken: async (token: string, identity: string) => {
    store.set(PUSH_TOKEN_KEY, token);
    store.set(OWNER_KEY, identity);
  },
  clearStoredPushToken: async () => {
    store.delete(PUSH_TOKEN_KEY);
    store.delete(OWNER_KEY);
  },
  stopPushDelivery: async () => stopPushDelivery(),
  resolveDevicePlatform: () => 'ios',
  getAppVersion: () => '0.1.0',
}));

const PENDING_KEY = 'watts.push.pendingRemovals';
const LEGACY_PENDING_KEY = 'watts.push.pendingUnregisterToken';

const HOME = 'https://coach.example.com';
const A = `${HOME}|athlete-a`;
const A_HOSTED = 'https://coachwatts.com|athlete-a';
const session = { instanceUrl: HOME, accessToken: 'access-a' };
const pending = () => JSON.parse(store.get(PENDING_KEY) ?? '[]') as unknown[];

const signOut = (
  endedSession: Promise<typeof session> | null = Promise.resolve(session),
  departing = A,
) => clearPushRegistrationOnSignOut(endedSession, Promise.resolve(departing));

function storeRegistration(token: string, identity = A) {
  store.set(PUSH_TOKEN_KEY, token);
  store.set(OWNER_KEY, identity);
}

beforeEach(() => {
  store.clear();
  acquire = async () => 'tok';
  registerMobileDevice.mockReset().mockResolvedValue({ ok: true });
  unregisterMobileDevice.mockReset().mockResolvedValue(undefined);
  stopPushDelivery.mockReset();
});

describe('clearPushRegistrationOnSignOut', () => {
  it('removes the device with the session that ended', async () => {
    storeRegistration('tok-1');

    await signOut();

    expect(unregisterMobileDevice).toHaveBeenCalledWith('tok-1', {
      timeoutMs: 5_000,
      endedSession: session,
    });
    expect(stopPushDelivery).not.toHaveBeenCalled();
    expect(store.size).toBe(0);
  });

  it('remembers the removal, its server and its account when it fails', async () => {
    storeRegistration('tok-2');
    unregisterMobileDevice.mockRejectedValueOnce(new Error('network down'));

    await signOut();

    expect(stopPushDelivery).toHaveBeenCalledTimes(1);
    expect(pending()).toEqual([{ token: 'tok-2', identity: A }]);
    // Local token is still cleared so a fresh registration can happen on next sign-in.
    expect(store.has(PUSH_TOKEN_KEY)).toBe(false);
  });

  it('stops delivery on the device without a request when the session was rejected', async () => {
    storeRegistration('tok-5');

    await signOut(null);

    expect(unregisterMobileDevice).not.toHaveBeenCalled();
    expect(stopPushDelivery).toHaveBeenCalledTimes(1);
    expect(pending()).toEqual([{ token: 'tok-5', identity: A }]);
  });

  it('is a no-op when there is no stored token', async () => {
    await signOut();
    expect(unregisterMobileDevice).not.toHaveBeenCalled();
    expect(store.size).toBe(0);
  });
});

describe('a sign-out during the registration', () => {
  it('stops a registration that has not been sent', async () => {
    let gotToken!: (token: string) => void;
    acquire = () => new Promise((resolve) => (gotToken = resolve));
    const registration = registerPushForAuthenticatedSession(A);
    await vi.waitFor(() => expect(gotToken).toBeDefined());

    bumpAuthSessionGeneration();
    gotToken('tok');

    await expect(registration).rejects.toThrow('session ended');
    expect(registerMobileDevice).not.toHaveBeenCalled();
    expect(store.has(PUSH_TOKEN_KEY)).toBe(false);
  });

  it('removes the device after a registration that is on its way', async () => {
    const order: string[] = [];
    let finish!: () => void;
    registerMobileDevice.mockImplementation(async () => {
      await new Promise<void>((resolve) => (finish = resolve));
      order.push('registered');
      return { ok: true };
    });
    unregisterMobileDevice.mockImplementation(async () => void order.push('removed'));
    const registration = registerPushForAuthenticatedSession(A);
    await vi.waitFor(() => expect(finish).toBeDefined());

    bumpAuthSessionGeneration();
    const removal = signOut();
    await vi.waitFor(() => expect(pending()).toHaveLength(1));
    finish();
    await Promise.all([expect(registration).rejects.toThrow('session ended'), removal]);

    expect(order).toEqual(['registered', 'removed']);
    expect(pending()).toEqual([]);
  });
});

describe('a registration that outlasts the first removal', () => {
  async function signOutDuringRegistration() {
    vi.useFakeTimers();
    try {
      const order: string[] = [];
      let finish!: () => void;
      registerMobileDevice.mockImplementation(async () => {
        await new Promise<void>((resolve) => (finish = resolve));
        order.push('registered');
        return { ok: true };
      });
      unregisterMobileDevice.mockImplementation(async () => {
        order.push('removed');
        if (order.includes('registered') && failLastRemoval) throw new Error('offline');
      });
      const registration = registerPushForAuthenticatedSession(A).catch(() => undefined);
      await vi.advanceTimersByTimeAsync(0);
      bumpAuthSessionGeneration();
      const removal = signOut();
      await vi.advanceTimersByTimeAsync(6_000);
      expect(pending()).toHaveLength(1);
      finish();
      await Promise.all([registration, removal]);
      return order;
    } finally {
      vi.useRealTimers();
    }
  }
  let failLastRemoval = false;

  it('is removed again after it', async () => {
    failLastRemoval = false;
    expect(await signOutDuringRegistration()).toEqual(['removed', 'registered', 'removed']);
    expect(pending()).toEqual([]);
  });

  it('stays to be removed later when that fails', async () => {
    failLastRemoval = true;
    await signOutDuringRegistration();
    expect(pending()).toEqual([{ token: 'tok', identity: A }]);
  });
});

describe('a registration that an older build stored without its owner', () => {
  it('is removed on the server and for the account that signed out', async () => {
    store.set(PUSH_TOKEN_KEY, 'tok-7');
    await signOut(null);
    expect(pending()).toEqual([{ token: 'tok-7', identity: A }]);
    await retryPendingPushUnregistration(A_HOSTED);
    expect(unregisterMobileDevice).not.toHaveBeenCalled();
  });

  it('is asked for once per account of that server when the account is not known', async () => {
    const removal = { token: 'tok-7', identity: `${HOME}|` };
    store.set(PUSH_TOKEN_KEY, 'tok-7');
    await signOut(null, `${HOME}|`);

    await retryPendingPushUnregistration(A_HOSTED);
    expect(unregisterMobileDevice).not.toHaveBeenCalled();
    await retryPendingPushUnregistration(A);
    await retryPendingPushUnregistration(A);
    expect(unregisterMobileDevice).toHaveBeenCalledTimes(1);
    expect(pending()).toEqual([{ ...removal, askedAs: [A] }]);
  });
});

describe('registerPushForAuthenticatedSession', () => {
  it('leaves the saved preferences of the account alone', async () => {
    await registerPushForAuthenticatedSession(A);
    expect(registerMobileDevice).toHaveBeenCalledWith({
      token: 'tok',
      platform: 'ios',
      appVersion: '0.1.0',
    });
  });

  it('settles the removals of this device on this server only', async () => {
    const elsewhere = { token: 'tok', identity: A_HOSTED };
    const otherToken = { token: 'tok-old', identity: `${HOME}|athlete-c` };
    store.set(PENDING_KEY, JSON.stringify([{ token: 'tok', identity: A }, elsewhere, otherToken]));
    await registerPushForAuthenticatedSession(`${HOME}|athlete-b`);
    expect(pending()).toEqual([elsewhere, otherToken]);
  });
});

describe('retryPendingPushUnregistration', () => {
  it('does nothing when no unregistration is pending', async () => {
    await retryPendingPushUnregistration(A);
    expect(unregisterMobileDevice).not.toHaveBeenCalled();
  });

  it('asks only the server and account the removal belongs to', async () => {
    store.set(PENDING_KEY, JSON.stringify([{ token: 'tok-3', identity: A }]));

    await retryPendingPushUnregistration(A_HOSTED);
    expect(unregisterMobileDevice).not.toHaveBeenCalled();
    expect(pending()).toHaveLength(1);

    await retryPendingPushUnregistration(A);
    expect(unregisterMobileDevice).toHaveBeenCalledWith('tok-3');
    expect(pending()).toEqual([]);
  });

  it('takes no answer as final for a removal stored without its origin', async () => {
    store.set(LEGACY_PENDING_KEY, 'tok-6');
    await retryPendingPushUnregistration(A_HOSTED);
    await retryPendingPushUnregistration(A);
    expect(unregisterMobileDevice.mock.calls).toEqual([['tok-6'], ['tok-6']]);
    expect(pending()).toEqual([{ token: 'tok-6', identity: null, askedAs: [A_HOSTED, A] }]);
    expect(store.has(LEGACY_PENDING_KEY)).toBe(false);
  });

  it('keeps the removal when the retry fails again', async () => {
    store.set(PENDING_KEY, JSON.stringify([{ token: 'tok-4', identity: A }]));
    unregisterMobileDevice.mockRejectedValueOnce(new Error('still offline'));

    await retryPendingPushUnregistration(A);

    expect(pending()).toEqual([{ token: 'tok-4', identity: A }]);
  });
});
