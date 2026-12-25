import { Text, View } from 'react-native';

import { friendlyError } from '@/src/api/errors';
import { useAuth } from '@/src/auth/AuthContext';
import { Button } from '@/src/components/Button';
import { AccountExit } from '@/src/features/activation/AccountExit';
import { openInstanceWeb } from '@/src/features/account/openInstanceWeb';
import { t } from '@/src/i18n';
import { SafeAreaView } from 'react-native-safe-area-context';

type Props = {
  error: unknown;
  isFetching: boolean;
  onRetry: () => void;
  /**
   * When provided, the athlete already has enough activation state saved
   * (soft-activated or connect-only) to reach the daily loop without a
   * successful status refresh — show an escape hatch instead of a hard block.
   */
  onDismiss?: () => void;
};

export function ActivationUnavailable({ error, isFetching, onRetry, onDismiss }: Props) {
  const { instanceUrl } = useAuth();

  return (
    <SafeAreaView className="flex-1 items-center justify-center bg-surface px-6">
      <Text
        accessibilityRole="header"
        className="text-center text-2xl font-semibold text-text-primary"
      >
        {t('Mobile activation unavailable')}
      </Text>
      <Text className="mt-3 text-center text-base leading-6 text-text-muted">
        {friendlyError(
          error,
          error instanceof Error
            ? error.message
            : t('This Coach Watts instance cannot continue mobile activation yet.'),
        )}
      </Text>
      {onDismiss ? (
        <Text className="mt-2 text-center text-sm text-text-muted">
          {t('Your setup is already saved — you can continue and finish anytime from Today.')}
        </Text>
      ) : null}
      <View className="mt-6 w-full gap-3">
        <Button label={t('Try again')} loading={isFetching} onPress={onRetry} />
        {onDismiss ? (
          <Button variant="secondary" label={t('Continue to Today')} onPress={onDismiss} />
        ) : null}
        <Button
          variant="secondary"
          label={t('Open Coach Watts on web')}
          onPress={() => void openInstanceWeb(instanceUrl, '/onboarding')}
        />
        <AccountExit />
      </View>
    </SafeAreaView>
  );
}
