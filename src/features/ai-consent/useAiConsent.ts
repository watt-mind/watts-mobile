import { useEffect, useState, useSyncExternalStore } from 'react';

import { useAuth } from '@/src/auth/AuthContext';
import { getAuthSessionGeneration, isAuthSessionCurrent } from '@/src/auth/authSessionGeneration';
import { activationIdentity } from '@/src/features/activation/connectLater';

import {
  getAiConsentState,
  loadAiConsent,
  loadLastIdentity,
  rememberIdentity,
  subscribeAiConsent,
  syncAiConsent,
  type AiConsentState,
} from './aiConsent';

type AiConsent = {
  /** The signed-in account, or null while the server could not be asked who it is. */
  identity: string | null;
  /** `unreachable`: nobody is known to be signed in here, so there is no one to ask. */
  state: AiConsentState | 'unreachable';
};

export function useAiConsent(): AiConsent {
  const { instanceUrl, user } = useAuth();
  const identity = activationIdentity(instanceUrl, user);
  // `undefined` until storage answers.
  const [lastIdentity, setLastIdentity] = useState<string | null | undefined>(undefined);
  const known = identity ?? lastIdentity ?? null;
  const state = useSyncExternalStore(subscribeAiConsent, () => getAiConsentState(known));

  useEffect(() => {
    if (identity || !instanceUrl) return;
    let active = true;
    void loadLastIdentity(instanceUrl).then((last) => {
      if (active) setLastIdentity(last);
    });
    return () => {
      active = false;
    };
  }, [identity, instanceUrl]);

  useEffect(() => {
    if (!known) return;
    const session = getAuthSessionGeneration();
    void (async () => {
      // Background sync looks the account up here, so record it before the gate can open.
      if (identity) await rememberIdentity(identity).catch(() => undefined);
      await loadAiConsent(known, { askAccountNext: identity !== null });
      if (identity && isAuthSessionCurrent(session))
        await syncAiConsent(identity).catch(() => undefined);
    })();
  }, [identity, known]);

  return { identity, state: !known && lastIdentity === null ? 'unreachable' : state };
}
