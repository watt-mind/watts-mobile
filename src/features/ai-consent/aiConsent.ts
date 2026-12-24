import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Explicit permission to share personal data with the third-party AI provider
 * (App Store guideline 5.1.2(i)). Stored per instance + account on this device.
 *
 * Bump the version whenever the provider or the shared data categories change,
 * so everyone is asked again.
 */
export const AI_CONSENT_VERSION = 1;

const STORAGE_PREFIX = 'watts.aiConsent.';
/** The account last seen on this device, for starts and background work that can't ask the server. */
const LAST_IDENTITY_KEY = 'watts.aiConsent.lastIdentity';

export type AiConsentState = 'unknown' | 'granted' | 'missing';

const states = new Map<string, AiConsentState>();
const listeners = new Set<() => void>();

function storageKey(identity: string): string {
  return `${STORAGE_PREFIX}${encodeURIComponent(identity)}`;
}

async function isGrantStored(identity: string): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(storageKey(identity))) === String(AI_CONSENT_VERSION);
  } catch {
    // Unreadable storage counts as no permission: ask again rather than assume it.
    return false;
  }
}

function setState(identity: string, state: AiConsentState): void {
  states.set(identity, state);
  listeners.forEach((listener) => listener());
}

export function subscribeAiConsent(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getAiConsentState(identity: string | null): AiConsentState {
  return identity ? (states.get(identity) ?? 'unknown') : 'unknown';
}

export async function loadAiConsent(identity: string): Promise<void> {
  if (getAiConsentState(identity) !== 'unknown') return;
  const granted = await isGrantStored(identity);
  // An answer given while the read was in flight wins over the stored value.
  if (getAiConsentState(identity) !== 'unknown') return;
  setState(identity, granted ? 'granted' : 'missing');
}

export async function grantAiConsent(identity: string): Promise<void> {
  await AsyncStorage.setItem(storageKey(identity), String(AI_CONSENT_VERSION));
  setState(identity, 'granted');
}

export async function withdrawAiConsent(identity: string): Promise<void> {
  await AsyncStorage.removeItem(storageKey(identity));
  setState(identity, 'missing');
}

export async function rememberIdentity(identity: string): Promise<void> {
  await AsyncStorage.setItem(LAST_IDENTITY_KEY, identity);
}

/** Call when an account leaves the device, so the next one never starts on its permission. */
export async function forgetLastIdentity(): Promise<void> {
  await AsyncStorage.removeItem(LAST_IDENTITY_KEY);
}

/** The account last seen on this instance, or null when there is none. */
export async function loadLastIdentity(instanceUrl: string): Promise<string | null> {
  try {
    const identity = await AsyncStorage.getItem(LAST_IDENTITY_KEY);
    return identity?.startsWith(`${instanceUrl.replace(/\/$/, '')}|`) ? identity : null;
  } catch {
    return null;
  }
}

/** For background work, which runs without the auth context: may the current account's data be sent? */
export async function isCurrentAccountGranted(): Promise<boolean> {
  try {
    const identity = await AsyncStorage.getItem(LAST_IDENTITY_KEY);
    return identity !== null && (await isGrantStored(identity));
  } catch {
    return false;
  }
}
