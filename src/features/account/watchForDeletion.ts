import { AppState, Platform } from 'react-native';

import { fetchUserInfo } from '@/src/api/client';
import { isAuthRejection } from '@/src/api/errors';
import { getAuthSessionGeneration } from '@/src/auth/authSessionGeneration';

/** The server deletes the account in the background, usually within seconds. */
const CHECKS_AFTER_MS = [0, 10_000, 30_000];

/** On Android the browser is another app, and opening it returns immediately. */
function backInApp(): Promise<void> {
  if (Platform.OS !== 'android') return Promise.resolve();
  return new Promise((resolve) => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      subscription.remove();
      resolve();
    });
  });
}

/**
 * After the visit to the deletion page: is the account still there? A rejected request ends
 * the session and clears the device (see `retryRejectedRequest`), so asking is all it takes.
 */
export async function watchForDeletion(): Promise<void> {
  const generation = getAuthSessionGeneration();
  await backInApp();
  for (const wait of CHECKS_AFTER_MS) {
    await new Promise((resolve) => setTimeout(resolve, wait));
    if (getAuthSessionGeneration() !== generation) return;
    try {
      await fetchUserInfo();
    } catch (error) {
      if (isAuthRejection(error)) return;
    }
  }
}
