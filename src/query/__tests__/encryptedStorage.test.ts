import AsyncStorage from '@react-native-async-storage/async-storage';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { _forgetKeyForTests, encryptedStorage } from '../encryptedStorage';
import * as secureStorage from '@/src/storage/secureStorage';

vi.mock('expo-crypto', () => import('@/src/test/mocks/expo-crypto-aes'));
vi.mock('@/src/storage/secureStorage', () => import('@/src/test/mocks/secure-storage'));

const NAME = 'cache';

const onDisk = async () => {
  const entries = await AsyncStorage.multiGet(await AsyncStorage.getAllKeys());
  return entries.filter(([key]) => key.startsWith(NAME)) as [string, string][];
};

/** As after a cold launch: no key in memory. */
function launch() {
  _forgetKeyForTests();
  return encryptedStorage;
}

describe('encryptedStorage', () => {
  beforeEach(async () => {
    await launch().removeItem(NAME);
  });

  it('keeps the text unreadable on disk and reads it back after a relaunch', async () => {
    await launch().setItem(NAME, 'Fáradt vagyok 😴');
    const stored = (await onDisk()).map(([, value]) => value);
    expect(stored).toHaveLength(2);
    expect(Buffer.from(stored.join(''), 'base64').toString()).not.toContain('vagyok');
    expect(await launch().getItem(NAME)).toBe('Fáradt vagyok 😴');
  });

  it('returns nothing when nothing is stored', async () => {
    expect(await launch().getItem(NAME)).toBeNull();
  });

  it('drops a write that was still encrypting when the cache was removed', async () => {
    const storage = launch();
    const write = storage.setItem(NAME, 'previous athlete');
    await storage.removeItem(NAME);
    await write;
    expect(await onDisk()).toEqual([]);
  });

  it('reads a cache written right after a removal at the next launch', async () => {
    const storage = launch();
    await storage.setItem(NAME, 'previous athlete');
    const removal = storage.removeItem(NAME);
    const write = storage.setItem(NAME, 'next athlete');
    await Promise.all([removal, write]);
    expect(await launch().getItem(NAME)).toBe('next athlete');
  });

  it('cannot read the old data once the key was thrown away', async () => {
    const storage = launch();
    await storage.setItem(NAME, 'previous athlete');
    const copy = await onDisk();
    await storage.removeItem(NAME);
    await AsyncStorage.multiSet(copy);
    await expect(storage.getItem(NAME)).rejects.toThrow();
  });

  it('gives back nothing when the data is removed during the read', async () => {
    const storage = launch();
    await storage.setItem(NAME, 'previous athlete');
    const read = storage.getItem(NAME);
    await storage.removeItem(NAME);
    expect(await read.catch(() => null)).toBeNull();
  });

  it('stores a large cache in parts that Android can read, and drops the ones left over', async () => {
    const large = 'ő'.repeat(700_000);
    await launch().setItem(NAME, large);
    const parts = await onDisk();
    expect(parts.length).toBeGreaterThan(3);
    for (const [, value] of parts) expect(value.length).toBeLessThan(1_000_000);
    expect((await launch().getItem(NAME)) === large).toBe(true);

    await launch().setItem(NAME, 'small');
    expect(await onDisk()).toHaveLength(2);
    expect(await launch().getItem(NAME)).toBe('small');
  });

  it('tries again after the Keychain was locked', async () => {
    const storage = launch();
    vi.mocked(secureStorage.getItemAsync).mockRejectedValueOnce(new Error('locked'));
    await expect(storage.setItem(NAME, 'a')).rejects.toThrow('locked');
    await storage.setItem(NAME, 'b');
    expect(await storage.getItem(NAME)).toBe('b');
  });
});
