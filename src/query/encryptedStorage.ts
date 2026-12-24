import AsyncStorage from '@react-native-async-storage/async-storage';
import { AESEncryptionKey, AESSealedData, aesDecryptAsync, aesEncryptAsync } from 'expo-crypto';

import { deleteItemAsync, getItemAsync, setItemAsync } from '@/src/storage/secureStorage';

const KEY_NAME = 'watts.reactQuery.key';
/** The IV is 12 bytes, so exactly this many base64 characters at the start. */
const IV_CHARS = 16;
/** Android can't read a stored value of 2 MB or more, so the text is stored in parts. */
const PART_CHARS = 500_000;

/** Changes at every removal, so that work from before it can't bring the old data back. */
let generation = 0;
let loadedKey: Promise<AESEncryptionKey> | null = null;

/**
 * Everything that touches the key or the stored parts runs one after another. Otherwise a write
 * right after a sign-out could use a key that the removal deletes, and nothing could read the
 * cache at the next launch.
 */
let queue: Promise<unknown> = Promise.resolve();

function inOrder<T>(step: () => Promise<T>): Promise<T> {
  const result = queue.then(step);
  queue = result.catch(() => undefined);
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
    const loading = inOrder(loadKey);
    loadedKey = loading;
    // The Keychain can be locked right now, so the next call tries again.
    loading.catch(() => {
      if (loadedKey === loading) loadedKey = null;
    });
  }
  return loadedKey;
}

function partNames(name: string, from: number, to: number): string[] {
  return Array.from({ length: Math.max(0, to - from) }, (_, i) => `${name}/${from + i}`);
}

/** `name` holds the number of parts, `name/0` and so on the parts. */
async function readParts(name: string): Promise<string | null> {
  const count = Number(await AsyncStorage.getItem(name));
  if (!count) return null;
  const parts = await AsyncStorage.multiGet(partNames(name, 0, count));
  return parts.map(([, part]) => part ?? '').join('');
}

async function writeParts(name: string, text: string): Promise<void> {
  const previous = Number(await AsyncStorage.getItem(name));
  const count = Math.ceil(text.length / PART_CHARS);
  await AsyncStorage.multiSet([
    [name, String(count)],
    ...partNames(name, 0, count).map((part, i): [string, string] => [
      part,
      text.slice(i * PART_CHARS, (i + 1) * PART_CHARS),
    ]),
  ]);
  if (previous > count) await AsyncStorage.multiRemove(partNames(name, count, previous));
}

async function removeParts(name: string): Promise<void> {
  const keys = await AsyncStorage.getAllKeys();
  await AsyncStorage.multiRemove(keys.filter((key) => key === name || key.startsWith(`${name}/`)));
}

/**
 * AsyncStorage with AES-256-GCM. AsyncStorage is a plain file, so the key is kept in the
 * Keychain or Keystore, and each removal throws it away.
 */
export const encryptedStorage = {
  async getItem(name: string): Promise<string | null> {
    const startedIn = generation;
    const stored = await inOrder(() => readParts(name));
    if (!stored) return null;
    const key = await encryptionKey();
    // Not `fromCombined`: on Android it takes no base64, whatever its types say.
    const sealed = AESSealedData.fromParts(stored.slice(0, IV_CHARS), stored.slice(IV_CHARS));
    const text = new TextDecoder().decode(await aesDecryptAsync(sealed, key));
    return generation === startedIn ? text : null;
  },

  async setItem(name: string, value: string): Promise<void> {
    const startedIn = generation;
    const sealed = await aesEncryptAsync(new TextEncoder().encode(value), await encryptionKey());
    const encoded = await sealed.combined('base64');
    await inOrder(async () => {
      if (generation === startedIn) await writeParts(name, encoded);
    });
  },

  async removeItem(name: string): Promise<void> {
    generation += 1;
    loadedKey = null;
    await inOrder(async () => {
      try {
        await removeParts(name);
      } finally {
        await deleteItemAsync(KEY_NAME);
      }
    });
  },
};

/** Forget the key in memory, as a cold launch does. */
export function _forgetKeyForTests(): void {
  loadedKey = null;
}
