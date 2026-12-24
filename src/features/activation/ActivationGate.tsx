import { Redirect, type Href } from 'expo-router';
import { View } from 'react-native';

import { useAuth } from '@/src/auth/AuthContext';
import { Spinner } from '@/src/components/Spinner';

import { activationIdentity } from './connectLater';
import { isPlanSkipped } from './skipPlan';
import { activationHrefForStatus, useActivationStatus } from './useActivationStatus';
import { wizardRequired } from './mapStatus';

type Props = {
  children: React.ReactNode;
};

/**
 * When the instance supports activation fields and the wizard is incomplete,
 * force the activation stack. Older / unsupported instances and status-fetch
 * failures degrade open (children) so returning athletes are not locked out.
 */
export function ActivationGate({ children }: Props) {
  const { instanceUrl, user } = useAuth();
  const { data, isLoading, isError } = useActivationStatus(true);

  if (isLoading && !data) {
    return (
      <View className="flex-1 items-center justify-center bg-surface">
        <Spinner />
      </View>
    );
  }

  if (isError) {
    return <>{children}</>;
  }

  const planSkipped =
    data?.mobileActivationStep === 'plan' && isPlanSkipped(activationIdentity(instanceUrl, user));

  if (data && wizardRequired(data) && !planSkipped) {
    const href = activationHrefForStatus(data);
    if (href) {
      return <Redirect href={href as Href} />;
    }
  }

  return <>{children}</>;
}
