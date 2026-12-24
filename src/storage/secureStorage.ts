import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

/**
 * Background sync runs while the iPhone is locked and needs the session then. The default
 * (`WHEN_UNLOCKED`) hides it, and also lets a restored backup carry it to another device.
 */
const NATIVE_OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

/**
 * SecureStore is native-only (Keychain / Keystore). On web the module stub is
 * empty, which surfaces as `setValueWithKeyAsync is not a function`.
 * Fall back to localStorage for browser/dev only — not equivalent security.
 */
export async function getItemAsync(key: string): Promise<string | null> {
  if (Platform.OS === 'web') {
    try {
      return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
    } catch {
      return null;
    }
  }
  return SecureStore.getItemAsync(key);
}

export async function setItemAsync(key: string, value: string): Promise<void> {
  if (Platform.OS === 'web') {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(key, value);
      }
    } catch {
      // ignore quota / private-mode failures
    }
    return;
  }
  await SecureStore.setItemAsync(key, value, NATIVE_OPTIONS);
}

export async function deleteItemAsync(key: string): Promise<void> {
  if (Platform.OS === 'web') {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(key);
      }
    } catch {
      // ignore
    }
    return;
  }
  await SecureStore.deleteItemAsync(key);
}
