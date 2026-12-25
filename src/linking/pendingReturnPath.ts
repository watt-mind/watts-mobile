import { deleteItemAsync, getItemAsync, setItemAsync } from '@/src/storage/secureStorage';

import { APP_HREFS, migrateLegacyAppHref } from './appHrefs';

const STORAGE_KEY = 'pending_deep_link_href';

/** In-memory cache so cold-start can read before SecureStore resolves. */
let memoryHref: string | null = null;

export function peekPendingReturnPath(): string | null {
  return memoryHref;
}

export async function setPendingReturnPath(href: string): Promise<void> {
  memoryHref = href;
  await setItemAsync(STORAGE_KEY, href);
}

export async function loadPendingReturnPath(): Promise<string | null> {
  if (memoryHref) return memoryHref;
  const stored = await getItemAsync(STORAGE_KEY);
  memoryHref = stored;
  return stored;
}

/** Read and clear the pending return path (after successful auth navigation). */
export async function consumePendingReturnPath(): Promise<string | null> {
  const href = memoryHref ?? (await getItemAsync(STORAGE_KEY));
  memoryHref = null;
  await deleteItemAsync(STORAGE_KEY);
  return href;
}

/** Where to go once nothing is in the way anymore: the preserved deep link, else Today. */
export async function consumeReturnHref(): Promise<string> {
  const pending = await consumePendingReturnPath();
  return pending ? migrateLegacyAppHref(pending) : APP_HREFS.today;
}

let setupOpen = false;

/**
 * The setup wizard opens Health Sync and Connected Apps on top of itself. These are not where
 * the link pointed, so the path is kept until the wizard is left. Returns the release.
 */
export function keepReturnPathDuringSetup(): () => void {
  setupOpen = true;
  return () => {
    setupOpen = false;
  };
}

export async function discardReachedReturnPath(): Promise<void> {
  if (!setupOpen) await clearPendingReturnPath();
}

export async function clearPendingReturnPath(): Promise<void> {
  memoryHref = null;
  await deleteItemAsync(STORAGE_KEY);
}
