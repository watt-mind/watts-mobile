import { beforeEach, describe, expect, it, vi } from 'vitest';

const keychain = new Map<string, string>();
vi.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 'after-first-unlock',
  getItemAsync: vi.fn(async (key: string) => keychain.get(key) ?? null),
  setItemAsync: vi.fn(async (key: string, value: string) => void keychain.set(key, value)),
  deleteItemAsync: vi.fn(async (key: string) => void keychain.delete(key)),
}));

import * as SecureStore from 'expo-secure-store';

import { deleteItemAsync, getItemAsync, setItemAsync } from '../secureStorage';

describe('secureStorage on a device', () => {
  const localStorage = { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() };

  beforeEach(() => {
    keychain.clear();
    vi.stubGlobal('localStorage', localStorage);
  });

  it('keeps values in the keychain and never in localStorage', async () => {
    await setItemAsync('token', 'secret');
    expect(keychain.get('token')).toBe('secret');
    expect(await getItemAsync('token')).toBe('secret');
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith('token', 'secret', {
      keychainAccessible: 'after-first-unlock',
    });

    await deleteItemAsync('token');
    expect(await getItemAsync('token')).toBeNull();

    expect(localStorage.getItem).not.toHaveBeenCalled();
    expect(localStorage.setItem).not.toHaveBeenCalled();
    expect(localStorage.removeItem).not.toHaveBeenCalled();
  });
});
