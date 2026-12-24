import { beforeEach, describe, expect, it, vi } from 'vitest';

const { store, storage } = vi.hoisted(() => {
  const store = new Map<string, string>();
  return {
    store,
    storage: {
      getItem: vi.fn(async (key: string) => store.get(key) ?? null),
      setItem: vi.fn(async (key: string, value: string) => {
        store.set(key, value);
      }),
      removeItem: vi.fn(async (key: string) => {
        store.delete(key);
      }),
    },
  };
});

vi.mock('@react-native-async-storage/async-storage', () => ({ default: storage }));

const A = 'https://coachwatts.com|athlete-a';
const B = 'https://coachwatts.com|athlete-b';

/** A fresh module copy stands in for an app restart: memory gone, storage kept. */
async function freshModule() {
  vi.resetModules();
  return import('../aiConsent');
}

describe('aiConsent', () => {
  beforeEach(() => {
    store.clear();
    vi.clearAllMocks();
  });

  it('is missing until the athlete allows it', async () => {
    const m = await freshModule();
    expect(m.getAiConsentState(A)).toBe('unknown');
    await m.loadAiConsent(A);
    expect(m.getAiConsentState(A)).toBe('missing');
  });

  it('survives a restart for that account only', async () => {
    await (await freshModule()).grantAiConsent(A);

    const m = await freshModule();
    await m.loadAiConsent(A);
    await m.loadAiConsent(B);
    expect(m.getAiConsentState(A)).toBe('granted');
    expect(m.getAiConsentState(B)).toBe('missing');
  });

  it('asks again when the stored version is out of date', async () => {
    const m = await freshModule();
    await m.grantAiConsent(A);
    for (const key of store.keys()) store.set(key, String(m.AI_CONSENT_VERSION - 1));

    const restarted = await freshModule();
    await restarted.loadAiConsent(A);
    expect(restarted.getAiConsentState(A)).toBe('missing');
  });

  it('notifies subscribers and forgets the permission when it is withdrawn', async () => {
    const m = await freshModule();
    await m.grantAiConsent(A);
    const listener = vi.fn();
    m.subscribeAiConsent(listener);

    await m.withdrawAiConsent(A);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(m.getAiConsentState(A)).toBe('missing');
    expect(store.size).toBe(0);
  });

  it('treats unreadable storage as no permission', async () => {
    const m = await freshModule();
    storage.getItem.mockRejectedValueOnce(new Error('disk'));
    await m.loadAiConsent(A);
    expect(m.getAiConsentState(A)).toBe('missing');
  });

  it('does not count a permission that could not be saved', async () => {
    const m = await freshModule();
    await m.loadAiConsent(A);
    storage.setItem.mockRejectedValueOnce(new Error('disk full'));
    await expect(m.grantAiConsent(A)).rejects.toThrow('disk full');
    expect(m.getAiConsentState(A)).toBe('missing');
  });

  it('answers for background work from the account last seen', async () => {
    const m = await freshModule();
    expect(await m.isCurrentAccountGranted()).toBe(false);

    await m.grantAiConsent(A);
    await m.rememberIdentity(A);
    expect(await m.isCurrentAccountGranted()).toBe(true);

    await m.rememberIdentity(B);
    expect(await m.isCurrentAccountGranted()).toBe(false);

    await m.rememberIdentity(A);
    await m.withdrawAiConsent(A);
    expect(await m.isCurrentAccountGranted()).toBe(false);
  });

  it('knows the last account only on its own instance', async () => {
    const m = await freshModule();
    await m.rememberIdentity(A);
    expect(await m.loadLastIdentity('https://coachwatts.com/')).toBe(A);
    expect(await m.loadLastIdentity('https://coachwatts.com.example')).toBeNull();
  });

  it('does not let the next account start on the permission of the one that left', async () => {
    const m = await freshModule();
    await m.rememberIdentity(A);
    await m.grantAiConsent(A);
    await m.forgetLastIdentity();

    expect(await m.loadLastIdentity('https://coachwatts.com')).toBeNull();
    expect(await m.isCurrentAccountGranted()).toBe(false);
  });
});
