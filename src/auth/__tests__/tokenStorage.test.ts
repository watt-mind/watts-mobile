import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  AuthSessionEndedError,
  bumpAuthSessionGeneration,
  resetAuthSessionGenerationForTests,
} from '../authSessionGeneration';
import { clearTokens, loadTokens, saveTokens, takeTokens } from '../tokenStorage';

const store = new Map<string, string>();
let bumpDuringAccessWrite = false;

vi.mock('@/src/storage/secureStorage', () => ({
  getItemAsync: vi.fn(async (key: string) => store.get(key) ?? null),
  setItemAsync: vi.fn(async (key: string, value: string) => {
    store.set(key, value);
    if (key === 'cw.accessToken' && bumpDuringAccessWrite) {
      bumpDuringAccessWrite = false;
      bumpAuthSessionGeneration();
    }
  }),
  deleteItemAsync: vi.fn(async (key: string) => {
    store.delete(key);
  }),
}));

describe('saveTokens', () => {
  beforeEach(() => {
    store.clear();
    bumpDuringAccessWrite = false;
    resetAuthSessionGenerationForTests();
  });

  it('keeps newer tokens when a refresh of the replaced ones ends late', async () => {
    await saveTokens({ accessToken: 'a-new', refreshToken: 'r-new', expiresIn: 60 });
    const kept = await saveTokens(
      { accessToken: 'a-late', refreshToken: 'r-late', expiresIn: 60 },
      undefined,
      'r-old',
    );
    expect(kept.accessToken).toBe('a-new');
    expect(store.get('cw.refreshToken')).toBe('r-new');

    await saveTokens({ accessToken: 'a3', refreshToken: 'r3' }, undefined, 'r-new');
    expect(store.get('cw.refreshToken')).toBe('r3');
  });

  it('does not bring a session back that ended during its refresh', async () => {
    await saveTokens({ accessToken: 'a1', refreshToken: 'r1', expiresIn: 60 });
    expect((await takeTokens())?.refreshToken).toBe('r1');

    await expect(
      saveTokens({ accessToken: 'a2', refreshToken: 'r2', expiresIn: 60 }, undefined, 'r1'),
    ).rejects.toBeInstanceOf(AuthSessionEndedError);
    expect(await loadTokens()).toBeNull();
  });

  it('deletes refresh token and expiry when explicitly null', async () => {
    await saveTokens({ accessToken: 'a1', refreshToken: 'r1', expiresIn: 3600 });
    expect(store.get('cw.refreshToken')).toBe('r1');
    expect(store.has('cw.accessExpiresAt')).toBe(true);

    const next = await saveTokens({
      accessToken: 'a2',
      refreshToken: null,
      expiresIn: null,
    });
    expect(next.refreshToken).toBeNull();
    expect(next.accessExpiresAt).toBeNull();
    expect(store.has('cw.refreshToken')).toBe(false);
    expect(store.has('cw.accessExpiresAt')).toBe(false);
  });

  it('preserves refresh token and expiry when omitted (undefined)', async () => {
    await saveTokens({ accessToken: 'a1', refreshToken: 'r1', expiresIn: 3600 });
    const kept = await saveTokens({ accessToken: 'a2' });
    expect(kept.refreshToken).toBe('r1');
    expect(kept.accessExpiresAt).not.toBeNull();
    expect(store.get('cw.refreshToken')).toBe('r1');
  });

  it('clears all keys', async () => {
    await saveTokens({ accessToken: 'a1', refreshToken: 'r1', expiresIn: 60 });
    await clearTokens();
    expect(await loadTokens()).toBeNull();
  });

  it('does not clear tokens tagged with a newer auth session generation', async () => {
    await saveTokens({ accessToken: 'old', refreshToken: 'r-old', expiresIn: 60 });
    const staleGeneration = 0;
    bumpAuthSessionGeneration();
    await saveTokens({ accessToken: 'new', refreshToken: 'r-new', expiresIn: 60 });

    await clearTokens(staleGeneration);

    const loaded = await loadTokens();
    expect(loaded?.accessToken).toBe('new');
    expect(loaded?.refreshToken).toBe('r-new');
  });

  it('clears a rejected access token only while it is the stored one', async () => {
    await saveTokens({ accessToken: 'a-new', refreshToken: 'r-new' });
    expect(await clearTokens(0, 'a-old')).toBe(false);
    expect(store.get('cw.refreshToken')).toBe('r-new');

    expect(await clearTokens(0, 'a-new')).toBe(true);
    expect(store.size).toBe(0);
  });

  it('removes a partial token save when the auth generation changes during persistence', async () => {
    bumpDuringAccessWrite = true;

    await expect(
      saveTokens({ accessToken: 'stale', refreshToken: 'r-stale', expiresIn: 60 }, 0),
    ).rejects.toThrow('Auth session changed during token save');

    expect(await loadTokens()).toBeNull();
    expect(store.has('cw.refreshToken')).toBe(false);
    expect(store.has('cw.authSessionGeneration')).toBe(false);
  });
});

describe('clearTokens after an app restart', () => {
  beforeEach(() => {
    store.clear();
    resetAuthSessionGenerationForTests();
  });

  it.each(['3', 'earlier-process:3'])(
    'clears tokens tagged %s by an earlier start',
    async (tag) => {
      await saveTokens({ accessToken: 'a1', refreshToken: 'r1', expiresIn: 60 });
      store.set('cw.authSessionGeneration', tag);

      await clearTokens(0);

      expect(await loadTokens()).toBeNull();
    },
  );
});
