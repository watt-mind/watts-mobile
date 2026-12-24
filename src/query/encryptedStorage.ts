import AsyncStorage from '@react-native-async-storage/async-storage';
import { AESEncryptionKey, AESSealedData, aesDecryptAsync, aesEncryptAsync } from 'expo-crypto';

import { deleteItemAsync, getItemAsync, setItemAsync } from '@/src/storage/secureStorage';

const KEY_NAME = 'watts.reactQuery.key';

/** Changes at every removal, so that a write that was still encrypting is dropped. */
let generation = 0;
let loadedKey: Promise<AESEncryptionKey> | null = null;

/**
 * Key reads, writes and removals run one after another. Otherwise a write right after a sign-out
 * could use a key that the removal deletes, and nothing could read the cache at the next launch.
 */
let keyQueue: Promise<unknown> = Promise.resolve();

function inKeyOrder<T>(step: () => Promise<T>): Promise<T> {
  const result = keyQueue.then(step);
  keyQueue = result.catch(() => undefined);
  return result;
}

async function loadKey(): Promise<AESEncryptionKey> {
  const stored = await getItemAsync(KEY_NAME);
  if (stored) return AESEncryptionKey.import(stored, 'base64');
  const key = await AESEncryptionKey.generate();
  await setItemAsync(KEY_NAME, await key.encoded('base64'));
  return key;
}

function encryptionKey(): Promise<AESEncryptionKey> {
  if (!loadedKey) {
    const loading = inKeyOrder(loadKey);
    loadedKey = loading;
    // The Keychain can be locked right now, so the next call tries again.
    loading.catch(() => {
      if (loadedKey === loading) loadedKey = null;
    });
  }
  return loadedKey;
}

/**
 * AsyncStorage with AES-256-GCM. AsyncStorage is a plain file, so the key is kept in the
 * Keychain or Keystore, and each removal throws it away.
 */
export const encryptedStorage = {
  async getItem(name: string): Promise<string | null> {
    const stored = await AsyncStorage.getItem(name);
    if (!stored) return null;
    const bytes = await aesDecryptAsync(AESSealedData.fromCombined(stored), await encryptionKey());
    return new TextDecoder().decode(bytes);
  },

  async setItem(name: string, value: string): Promise<void> {
    const startedIn = generation;
    const sealed = await aesEncryptAsync(new TextEncoder().encode(value), await encryptionKey());
    const encoded = await sealed.combined('base64');
    if (generation === startedIn) await AsyncStorage.setItem(name, encoded);
  },

  async removeItem(name: string): Promise<void> {
    generation += 1;
    loadedKey = null;
    const keyRemoved = inKeyOrder(() => deleteItemAsync(KEY_NAME));
    await Promise.all([AsyncStorage.removeItem(name), keyRemoved]);
  },
};

/** Forget the key in memory, as a cold launch does. */
export function _forgetKeyForTests(): void {
  loadedKey = null;
}
