import { reloadAppAsync } from 'expo';
import { getLocales } from 'expo-localization';
import * as SecureStore from 'expo-secure-store';
import { AppState, Platform } from 'react-native';

import { normalizeLocale, type AppLocale } from './locales';

const STORAGE_KEY = 'watts.language.v1';

/** The first of the reader's languages that the app has, or their first language. */
export function deviceLanguageTag(): string {
  const tags = getLocales().map((entry) => entry.languageTag);
  return tags.find((tag) => normalizeLocale(tag)) ?? tags[0] ?? 'en-US';
}

/** The language chosen in Settings, or null to follow the device. */
export function readLanguagePreference(): AppLocale | null {
  try {
    const stored =
      Platform.OS === 'web'
        ? (globalThis.localStorage?.getItem(STORAGE_KEY) ?? null)
        : SecureStore.getItem(STORAGE_KEY, {
            keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
          });
    return normalizeLocale(stored);
  } catch {
    return null;
  }
}

function writeLanguagePreference(preference: AppLocale | null): void {
  if (Platform.OS === 'web') {
    globalThis.localStorage?.setItem(STORAGE_KEY, preference ?? '');
    return;
  }
  SecureStore.setItem(STORAGE_KEY, preference ?? '', {
    keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
  });
}

/** Saves the choice and restarts the app's JavaScript, which reads it again. */
export async function changeLanguagePreference(preference: AppLocale | null): Promise<void> {
  writeLanguagePreference(preference);
  await reloadAppAsync('Language changed');
}

/** Android keeps the app running when the phone's language changes. */
export function followDeviceLanguage(activeLocale: AppLocale): () => void {
  const subscription = AppState.addEventListener('change', (state) => {
    if (state !== 'active' || readLanguagePreference()) return;
    if ((normalizeLocale(deviceLanguageTag()) ?? 'en') === activeLocale) return;
    void reloadAppAsync('Device language changed');
  });
  return () => subscription.remove();
}
