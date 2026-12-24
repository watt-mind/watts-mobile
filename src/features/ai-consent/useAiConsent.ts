import { useEffect, useSyncExternalStore } from 'react';

import { useAuth } from '@/src/auth/AuthContext';
import { activationIdentity } from '@/src/features/activation/connectLater';

import { getAiConsentState, loadAiConsent, subscribeAiConsent } from './aiConsent';

export function useAiConsent() {
  const { instanceUrl, user } = useAuth();
  const identity = activationIdentity(instanceUrl, user);
  const state = useSyncExternalStore(subscribeAiConsent, () => getAiConsentState(identity));

  useEffect(() => {
    if (identity) void loadAiConsent(identity);
  }, [identity]);

  return { identity, state };
}
