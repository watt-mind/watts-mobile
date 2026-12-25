import { Redirect, type Href } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import {
  activationHrefForStatus,
  useActivationStatus,
} from '@/src/features/activation/useActivationStatus';
import { Spinner } from '@/src/components/Spinner';
import { wizardRequired } from '@/src/features/activation/mapStatus';
import { consumeReturnHref } from '@/src/linking/pendingReturnPath';

/**
 * Post-login / authenticated index entry: activation wizard when needed,
 * otherwise honor a preserved deep-link return path.
 */
export function AuthenticatedEntry() {
  const { data: activation, isLoading, isError } = useActivationStatus(true);
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const activationHref =
    !isError && activation && wizardRequired(activation)
      ? (activationHrefForStatus(activation) ?? '/(activation)')
      : null;

  useEffect(() => {
    if (isLoading || activationHref) return;

    let cancelled = false;
    void consumeReturnHref().then((href) => {
      if (!cancelled) setPendingHref(href);
    });
    return () => {
      cancelled = true;
    };
  }, [activationHref, isLoading]);

  const href = activationHref ?? pendingHref;

  if (!href) {
    return (
      <View className="flex-1 items-center justify-center bg-surface">
        <Spinner />
      </View>
    );
  }

  return <Redirect href={href as Href} />;
}
