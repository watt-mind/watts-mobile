import * as WebBrowser from 'expo-web-browser';
import { Alert } from 'react-native';

import { openExternalUrl } from '@/src/features/subscriptions/links';

/**
 * Opens the terms or the privacy policy inside the app, because some devices
 * (App Review's among them) refuse to leave it for the system browser. The
 * system browser is the fallback, and an alert shows the address if both fail.
 */
export async function openLegalPage(url: string): Promise<void> {
  try {
    await WebBrowser.openBrowserAsync(url);
  } catch {
    const result = await openExternalUrl(url);
    if (!result.ok) Alert.alert(result.message);
  }
}
