import { beforeEach, describe, expect, it, vi } from 'vitest';

const { store, storage, account } = vi.hoisted(() => {
  const account = {
    fetchAccountAiConsent: vi.fn(),
    saveAccountAiConsent: vi.fn(),
  };
  const store = new Map<string, string>();
  return {
    account,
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
vi.mock('../aiConsentApi', () => account);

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
    account.fetchAccountAiConsent.mockReset().mockResolvedValue(null);
    account.saveAccountAiConsent.mockReset().mockResolvedValue(undefined);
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

describe('aiConsent and the account', () => {
  const V = '2';

  beforeEach(() => {
    store.clear();
    account.fetchAccountAiConsent.mockReset().mockResolvedValue(null);
    account.saveAccountAiConsent.mockReset().mockResolvedValue(undefined);
  });

  it('asks the account before the athlete on a new device', async () => {
    const m = await freshModule();
    await m.loadAiConsent(A, { askAccountNext: true });
    expect(m.getAiConsentState(A)).toBe('unknown');

    account.fetchAccountAiConsent.mockResolvedValue({ granted: true, version: V });
    await m.syncAiConsent(A);
    expect(m.getAiConsentState(A)).toBe('granted');
  });

  it('asks the athlete when the account agreed to an older version or cannot be reached', async () => {
    for (const answer of [{ granted: true, version: '0' }, null]) {
      const m = await freshModule();
      account.fetchAccountAiConsent.mockResolvedValue(answer);
      await m.syncAiConsent(A);
      expect(m.getAiConsentState(A)).toBe('missing');
    }
  });

  it('follows a withdrawal on another device', async () => {
    const m = await freshModule();
    await m.grantAiConsent(A);
    account.fetchAccountAiConsent.mockResolvedValue({ granted: false, version: V });
    await m.syncAiConsent(A);
    expect(m.getAiConsentState(A)).toBe('missing');
    expect(store.size).toBe(0);
  });

  it('tells the account about a permission given before it could store one', async () => {
    const m = await freshModule();
    await m.grantAiConsent(A);
    account.saveAccountAiConsent.mockClear();
    account.fetchAccountAiConsent.mockResolvedValue({ granted: null, version: null });
    await m.syncAiConsent(A);
    expect(account.saveAccountAiConsent).toHaveBeenCalledWith(true, V);
    expect(m.getAiConsentState(A)).toBe('granted');
  });

  it('keeps the permission when a withdrawal does not reach the account', async () => {
    const m = await freshModule();
    await m.grantAiConsent(A);
    account.saveAccountAiConsent.mockRejectedValueOnce(new Error('offline'));
    await expect(m.withdrawAiConsent(A)).rejects.toThrow('offline');
    expect(m.getAiConsentState(A)).toBe('granted');
  });

  it('opens for a permission of the account that this device cannot save', async () => {
    const m = await freshModule();
    account.fetchAccountAiConsent.mockResolvedValue({ granted: true, version: V });
    storage.setItem.mockRejectedValueOnce(new Error('disk full'));
    await m.syncAiConsent(A);
    expect(m.getAiConsentState(A)).toBe('granted');
  });

  it('counts a withdrawal that this device cannot save', async () => {
    const m = await freshModule();
    await m.grantAiConsent(A);
    await m.rememberIdentity(A);
    storage.removeItem.mockRejectedValueOnce(new Error('disk full'));
    await m.withdrawAiConsent(A);
    expect(m.getAiConsentState(A)).toBe('missing');
    expect(await m.isCurrentAccountGranted()).toBe(false);

    // Offline, the leftover on the disk must not bring the permission back.
    await m.syncAiConsent(A);
    expect(m.getAiConsentState(A)).toBe('missing');
  });

  it.each([1, 2])('stays withdrawn after a restart when %i removals fail', async (failures) => {
    const m = await freshModule();
    await m.grantAiConsent(A);
    await m.rememberIdentity(A);
    storage.removeItem.mockRejectedValueOnce(new Error('disk'));
    if (failures === 2) storage.setItem.mockRejectedValueOnce(new Error('disk'));
    await m.withdrawAiConsent(A);

    const restarted = await freshModule();
    const last = await restarted.loadLastIdentity('https://coachwatts.com');
    if (last) await restarted.loadAiConsent(last);
    expect(restarted.getAiConsentState(last)).not.toBe('granted');
    expect(await restarted.isCurrentAccountGranted()).toBe(false);
  });

  it('can be withdrawn again when nothing could be stored', async () => {
    const m = await freshModule();
    await m.grantAiConsent(A);
    storage.setItem.mockRejectedValueOnce(new Error('disk'));
    storage.removeItem.mockRejectedValueOnce(new Error('disk'));
    storage.removeItem.mockRejectedValueOnce(new Error('disk'));
    await expect(m.withdrawAiConsent(A)).rejects.toThrow('disk');
    expect(m.getAiConsentState(A)).toBe('granted');

    await m.withdrawAiConsent(A);
    expect(m.getAiConsentState(A)).toBe('missing');
  });

  it('ignores a lookup that is older than an answer given here', async () => {
    const m = await freshModule();
    let answer!: (value: unknown) => void;
    account.fetchAccountAiConsent.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const sync = m.syncAiConsent(A);
    await m.grantAiConsent(A);
    answer({ granted: false, version: V });
    await sync;
    expect(m.getAiConsentState(A)).toBe('granted');
  });

  it('asks again when the account only agreed to an earlier list of AI providers', async () => {
    const m = await freshModule();
    account.fetchAccountAiConsent.mockResolvedValue({ granted: true, version: '1' });
    await m.syncAiConsent(A);
    expect(m.getAiConsentState(A)).toBe('missing');
    expect(account.saveAccountAiConsent).not.toHaveBeenCalled();
  });

  it('stops background uploads after a withdrawal on another device', async () => {
    const m = await freshModule();
    await m.grantAiConsent(A);
    await m.rememberIdentity(A);
    expect(await m.isCurrentAccountGranted()).toBe(true);

    account.fetchAccountAiConsent.mockResolvedValue({ granted: false, version: '1' });
    expect(await m.isCurrentAccountGranted()).toBe(false);
    expect(m.getAiConsentState(A)).toBe('missing');
  });
});
