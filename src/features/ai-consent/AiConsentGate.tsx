/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md · designed-as-app */
import { useAnnounce } from '@/src/hooks/useAnnounce';
import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/src/auth/AuthContext';
import { Button } from '@/src/components/Button';
import { Spinner } from '@/src/components/Spinner';
import { confirmAccountDeletion } from '@/src/features/account/confirmAccountDeletion';
import { openLegalPage } from '@/src/features/account/openLegalPage';
import { PRIVACY_POLICY_URL } from '@/src/features/account/paths';

import { AiConsentDetails } from './AiConsentDetails';
import { grantAiConsent } from './aiConsent';
import { AI_CONSENT_SUMMARY, AI_CONSENT_TITLE, AI_PROVIDER_NAME } from './copy';
import { useAiConsent } from './useAiConsent';
import { t } from '@/src/i18n';
import { tRich } from '@/src/i18n/rich';

function AiConsentScreen({ identity }: { identity: string }) {
  const { instanceUrl, user, signOut } = useAuth();
  const [busy, setBusy] = useState<'agree' | 'signOut' | null>(null);
  const [error, setError] = useState<string | null>(null);
  useAnnounce(error);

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
            {t('What we send to {provider}', { provider: AI_PROVIDER_NAME })}
          </Text>
          <AiConsentDetails />
        </View>

        <Text className="mt-4 text-sm leading-5 text-text-muted">
          {tRich(
            'Coach Watts can’t coach you without it. You can withdraw your permission at any time in Settings. Read more in the <privacy>Privacy Policy</privacy>.',
            {
              privacy: (text) => (
                <Text
                  accessibilityRole="link"
                  className="text-brand"
                  onPress={() => void openLegalPage(PRIVACY_POLICY_URL)}
                >
                  {text}
                </Text>
              ),
            },
          )}
        </Text>

        {error ? (
          <Text accessibilityLiveRegion="polite" className="mt-4 text-sm text-danger">
            {error}
          </Text>
        ) : null}

        <Button
          testID="ai-consent-agree"
          className="mt-8"
          label={t('Allow and continue')}
          loading={busy === 'agree'}
          disabled={busy === 'signOut'}
          onPress={() =>
            void run(
              'agree',
              () => grantAiConsent(identity),
              t('Could not save your choice. Please try again.'),
            )
          }
        />
        <Button
          testID="ai-consent-sign-out"
          className="mt-3"
          variant="secondary"
          label={t('Don’t allow and sign out')}
          loading={busy === 'signOut'}
          disabled={busy === 'agree'}
          onPress={() =>
            void run('signOut', signOut, t('Could not sign you out. Please try again.'))
          }
        />
        <Pressable
          accessibilityRole="link"
          className="mt-4 items-center py-2"
          hitSlop={8}
          onPress={() => confirmAccountDeletion({ instanceUrl, user })}
        >
          <Text className="text-sm font-medium text-text-muted">{t('Delete my account')}</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

/** Offline start without a known, permitted account. AuthContext keeps retrying meanwhile. */
function AccountUnreachable() {
  const { refreshUser, signOut } = useAuth();
  const [busy, setBusy] = useState(false);

  const retry = async () => {
    setBusy(true);
    try {
      await refreshUser();
    } catch {
      // Still unreachable: the screen stays and the athlete can try again.
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView
      testID="ai-consent-unreachable"
      className="flex-1 items-center justify-center bg-surface px-6"
    >
      <Text
        accessibilityRole="header"
        className="text-center text-2xl font-semibold text-text-primary"
      >
        {t('Can’t reach Coach Watts')}
      </Text>
      <Text className="mt-3 text-center text-base leading-6 text-text-muted">
        {t('Check your internet connection. We’ll open your account as soon as we can reach it.')}
      </Text>
      <View className="mt-6 w-full gap-3">
        <Button label={t('Try again')} loading={busy} onPress={() => void retry()} />
        <Button variant="secondary" label={t('Sign out')} onPress={() => void signOut()} />
      </View>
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
 * account has given permission. When the app starts offline, the permission of
 * the account last used on this device counts; without one the app waits until
 * it can find out who is signed in.
 */
export function AiConsentGate({ children, exempt = false }: Props) {
  const { identity, state } = useAiConsent();

  if (exempt || state === 'granted') return <>{children}</>;
  if (state === 'missing' && identity) return <AiConsentScreen identity={identity} />;
  if (state !== 'unknown') return <AccountUnreachable />;
  return (
    <View className="flex-1 items-center justify-center bg-surface">
      <Spinner />
    </View>
  );
}
