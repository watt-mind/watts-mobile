/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md · designed-as-app */
import { useState, type ReactNode } from 'react';
import { Linking, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/src/auth/AuthContext';
import { Button } from '@/src/components/Button';
import { Spinner } from '@/src/components/Spinner';
import { openInstanceWeb } from '@/src/features/account/openInstanceWeb';
import { PRIVACY_POLICY_URL } from '@/src/features/account/paths';
import { dangerZoneWebPath } from '@/src/features/profile/mapProfile';

import { AiConsentDetails } from './AiConsentDetails';
import { grantAiConsent } from './aiConsent';
import { AI_CONSENT_SUMMARY, AI_CONSENT_TITLE, AI_PROVIDER_NAME } from './copy';
import { useAiConsent } from './useAiConsent';

function AiConsentScreen({ identity }: { identity: string }) {
  const { instanceUrl, signOut } = useAuth();
  const [busy, setBusy] = useState<'agree' | 'signOut' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (action: 'agree' | 'signOut', task: () => Promise<void>, failure: string) => {
    setError(null);
    setBusy(action);
    try {
      await task();
    } catch {
      setError(failure);
    } finally {
      setBusy(null);
    }
  };

  return (
    <SafeAreaView testID="ai-consent-screen" className="flex-1 bg-surface">
      <ScrollView contentContainerClassName="mx-auto w-full max-w-xl px-6 pb-10 pt-10">
        <Text accessibilityRole="header" className="text-2xl font-semibold text-text-primary">
          {AI_CONSENT_TITLE}
        </Text>
        <Text className="mt-3 text-base leading-6 text-text-body">{AI_CONSENT_SUMMARY}</Text>

        <View className="mt-6 rounded-xl border border-border bg-card p-4">
          <Text className="mb-2 text-base font-medium text-text-primary">
            What we send to {AI_PROVIDER_NAME}
          </Text>
          <AiConsentDetails />
        </View>

        <Text className="mt-4 text-sm leading-5 text-text-muted">
          Coach Watts can’t coach you without it. You can withdraw your permission at any time in
          Settings. Read more in the{' '}
          <Text
            accessibilityRole="link"
            className="text-brand"
            onPress={() => void Linking.openURL(PRIVACY_POLICY_URL)}
          >
            Privacy Policy
          </Text>
          .
        </Text>

        {error ? <Text className="mt-4 text-sm text-danger">{error}</Text> : null}

        <Button
          testID="ai-consent-agree"
          className="mt-8"
          label="Allow and continue"
          loading={busy === 'agree'}
          disabled={busy === 'signOut'}
          onPress={() =>
            void run(
              'agree',
              () => grantAiConsent(identity),
              'Could not save your choice. Please try again.',
            )
          }
        />
        <Button
          testID="ai-consent-sign-out"
          className="mt-3"
          variant="secondary"
          label="Don’t allow and sign out"
          loading={busy === 'signOut'}
          disabled={busy === 'agree'}
          onPress={() => void run('signOut', signOut, 'Could not sign you out. Please try again.')}
        />
        <Pressable
          accessibilityRole="link"
          className="mt-4 items-center py-2"
          hitSlop={8}
          onPress={() => void openInstanceWeb(instanceUrl, dangerZoneWebPath())}
        >
          <Text className="text-sm font-medium text-text-muted">Delete my account</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

type Props = {
  children: ReactNode;
  /** For a screen that asks for the permission itself. */
  exempt?: boolean;
};

/**
 * Blocks everything that can send personal data to the AI provider until this
 * account has given permission. Without an account identity (offline start)
 * there is nobody to ask yet, so children render and the gate closes once the
 * account is known.
 */
export function AiConsentGate({ children, exempt = false }: Props) {
  const { identity, state } = useAiConsent();

  if (exempt || !identity || state === 'granted') return <>{children}</>;
  if (state === 'missing') return <AiConsentScreen identity={identity} />;
  return (
    <View className="flex-1 items-center justify-center bg-surface">
      <Spinner />
    </View>
  );
}
