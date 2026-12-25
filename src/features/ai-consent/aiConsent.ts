import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  assertAuthSessionCurrent,
  getAuthSessionGeneration,
} from '@/src/auth/authSessionGeneration';

import { fetchAccountAiConsent, saveAccountAiConsent } from './aiConsentApi';

/**
 * Explicit permission to share personal data with the third-party AI provider
 * (App Store guideline 5.1.2(i)). The account on the server holds the answer; this device
 * keeps a copy per instance + account for offline starts and background work.
 *
 * Bump the version whenever the provider or the shared data categories change,
 * so everyone is asked again.
 */
export const AI_CONSENT_VERSION = 1;

const STORAGE_PREFIX = 'watts.aiConsent.';
/** The account last seen on this device, for starts and background work that can't ask the server. */
const LAST_IDENTITY_KEY = 'watts.aiConsent.lastIdentity';

/** Any value but the current version means no permission. */
const WITHDRAWN = 'withdrawn';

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

async function storeLocally(identity: string, granted: boolean): Promise<void> {
  if (granted) await AsyncStorage.setItem(storageKey(identity), String(AI_CONSENT_VERSION));
  else await forgetGrant(identity);
}

/**
 * A stored permission opens the app again at a start without a connection, so when it can't be
 * removed, something else has to stop that: another value, or not knowing the last account.
 */
async function forgetGrant(identity: string): Promise<void> {
  try {
    await AsyncStorage.removeItem(storageKey(identity));
  } catch {
    await AsyncStorage.setItem(storageKey(identity), WITHDRAWN).catch(() =>
      AsyncStorage.removeItem(LAST_IDENTITY_KEY),
    );
  }
}

/** What was answered since the start counts more than storage, where saving it may have failed. */
async function isGranted(identity: string): Promise<boolean> {
  const state = getAiConsentState(identity);
  return state === 'unknown' ? isGrantStored(identity) : state === 'granted';
}

/** The account's own answer holds even when this device can't save it; the next lookup tries again. */
async function followAccount(identity: string, granted: boolean): Promise<void> {
  setState(identity, granted ? 'granted' : 'missing');
  try {
    await storeLocally(identity, granted);
  } catch (error) {
    console.warn('Could not save the AI permission on this device', error);
  }
}

/** Counts answers given here, so an older lookup can't undo one. */
let answers = 0;

/**
 * The answer known on this device. With `askAccountNext`, a missing one stays unknown,
 * because `syncAiConsent` asks the account before the athlete is asked.
 */
export async function loadAiConsent(
  identity: string,
  { askAccountNext = false }: { askAccountNext?: boolean } = {},
): Promise<void> {
  if (getAiConsentState(identity) !== 'unknown') return;
  const granted = await isGrantStored(identity);
  // An answer given while the read was in flight wins over the stored value.
  if (getAiConsentState(identity) !== 'unknown') return;
  if (granted) setState(identity, 'granted');
  else if (!askAccountNext) setState(identity, 'missing');
}

/**
 * Bring this device in line with the signed-in account: a withdrawal on another device
 * counts here, and so does a permission for the current version. Call only while `identity`
 * is the signed-in account.
 */
export async function syncAiConsent(identity: string): Promise<void> {
  const session = getAuthSessionGeneration();
  const answersBefore = answers;
  const account = await fetchAccountAiConsent();
  if (answers !== answersBefore) return;
  const grantedHere = await isGranted(identity);
  if (answers !== answersBefore) return;
  assertAuthSessionCurrent(session);

  if (account?.granted === false) return followAccount(identity, false);
  if (account?.granted === true && account.version === String(AI_CONSENT_VERSION)) {
    return followAccount(identity, true);
  }
  setState(identity, grantedHere ? 'granted' : 'missing');
  // Agreed here before the account could store it.
  if (account && grantedHere) await saveAccountAiConsent(true, String(AI_CONSENT_VERSION));
}

/** Call only while `identity` is the signed-in account: the answer goes to that account. */
export async function grantAiConsent(identity: string): Promise<void> {
  const session = getAuthSessionGeneration();
  answers += 1;
  await saveAccountAiConsent(true, String(AI_CONSENT_VERSION));
  assertAuthSessionCurrent(session);
  await storeLocally(identity, true);
  setState(identity, 'granted');
}

/** The gate closes last: if a step before fails, the athlete must still be able to try again. */
export async function withdrawAiConsent(identity: string): Promise<void> {
  answers += 1;
  await storeLocally(identity, false);
  await saveAccountAiConsent(false, String(AI_CONSENT_VERSION));
  setState(identity, 'missing');
}

export async function rememberIdentity(identity: string): Promise<void> {
  await AsyncStorage.setItem(LAST_IDENTITY_KEY, identity);
}

/** Call when an account leaves the device, so the next one never starts on its permission. */
export async function forgetLastIdentity(): Promise<void> {
  // The next sign-in looks the answer up again: it may have been given on another device.
  states.clear();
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

/**
 * May the current account's data be sent? Asks the account first, so a withdrawal on another
 * device or the web stops an upload that starts before the gate has noticed it. Works without
 * the auth context, for background work.
 */
export async function isCurrentAccountGranted(): Promise<boolean> {
  try {
    const identity = await AsyncStorage.getItem(LAST_IDENTITY_KEY);
    if (identity === null || !(await isGranted(identity))) return false;
    const answersBefore = answers;
    const account = await fetchAccountAiConsent();
    // Someone else may have signed in, or answered here, while the account was asked.
    if ((await AsyncStorage.getItem(LAST_IDENTITY_KEY)) !== identity) return false;
    if (account?.granted === false && answers === answersBefore) {
      await followAccount(identity, false);
    }
    return await isGranted(identity);
  } catch {
    return false;
  }
}
