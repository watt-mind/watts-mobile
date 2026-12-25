/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md · designed-as-app */
import { useAnnounce } from '@/src/hooks/useAnnounce';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { friendlyError } from '@/src/api/errors';
import {
  assertAuthSessionCurrent,
  getAuthSessionGeneration,
  isAuthSessionCurrent,
} from '@/src/auth/authSessionGeneration';
import { Button } from '@/src/components/Button';
import { openLegalPage } from '@/src/features/account/openLegalPage';
import { PRIVACY_POLICY_URL, TERMS_OF_SERVICE_URL } from '@/src/features/account/paths';
import { AccountExit } from '@/src/features/activation/AccountExit';
import { trackActivationEvent } from '@/src/features/activation/analytics';
import { POLICY_VERSIONS, submitConsent } from '@/src/features/activation/api';
import { useAdvanceActivationStatus } from '@/src/features/activation/useActivationStatus';
import { AiConsentDetails } from '@/src/features/ai-consent/AiConsentDetails';
import { grantAiConsent } from '@/src/features/ai-consent/aiConsent';
import { AI_CONSENT_SUMMARY, AI_PROVIDER_NAME } from '@/src/features/ai-consent/copy';
import { useAiConsent } from '@/src/features/ai-consent/useAiConsent';
import { t } from '@/src/i18n';
import { tRich } from '@/src/i18n/rich';

// Human-readable disclosure of the HealthKit / Health Connect record types
// read for coaching (see src/features/health/syncPermissions.ts for the exact
// native identifiers). Kept local to this screen — it's the only place that
// needs a user-facing label per type; syncPermissions.ts stays type-only.
const HEALTH_DATA_TYPES_READ = [
  t('Body weight & body fat percentage'),
  t('Sleep'),
  t('Heart rate & resting heart rate'),
  t('Heart rate variability (HRV)'),
  t('Blood oxygen (SpO2) & respiratory rate'),
  t('VO2 max'),
  t('Steps & flights climbed'),
  t('Active & resting calories burned'),
  t('Distance (walking, running, cycling, swimming, wheelchair)'),
  t('Cycling & running power, cadence, and speed'),
  t('Workouts, including GPS routes'),
];

export default function ActivationConsentScreen() {
  const router = useRouter();
  const advance = useAdvanceActivationStatus();
  const { identity } = useAiConsent();
  const [terms, setTerms] = useState(false);
  const [health, setHealth] = useState(false);
  const [ai, setAi] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useAnnounce(error);
  const [showHealthDataTypes, setShowHealthDataTypes] = useState(false);
  const [showAiData, setShowAiData] = useState(false);

  const onContinue = async () => {
    setError(null);
    setBusy(true);
    // The athlete can sign out below while this is pending. The rest is then nobody's answer.
    const session = getAuthSessionGeneration();
    try {
      await submitConsent({
        termsVersion: POLICY_VERSIONS.terms,
        privacyPolicyVersion: POLICY_VERSIONS.privacy,
      });
      assertAuthSessionCurrent(session);
      if (identity) await grantAiConsent(identity);
      assertAuthSessionCurrent(session);
      trackActivationEvent('activation_consent_completed');
      await advance({ mobileActivationStep: 'goal' });
      router.replace('/(activation)/goal');
    } catch (err) {
      if (!isAuthSessionCurrent(session)) return;
      setError(friendlyError(err, t('Could not save consent')));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-surface" edges={['bottom']}>
      <ScrollView contentContainerClassName="content-column px-6 pb-10 pt-2">
        <Text accessibilityRole="header" className="text-2xl font-semibold text-text-primary">
          {t('Before we coach you')}
        </Text>
        <Text className="mt-2 text-base text-text-muted">
          {t(
            'Coach Watts processes training and health-related data to personalize recommendations. Please review and accept to continue.',
          )}
        </Text>

        <View className="mt-8 gap-4">
          <View className="flex-row items-center justify-between gap-4 rounded-xl border border-border bg-card p-4">
            <View className="flex-1">
              <Text className="text-base font-medium text-text-primary">
                {t('Terms & privacy')}
              </Text>
              <Text className="mt-1 text-sm text-text-muted">
                {tRich('I accept the <terms>Terms</terms> and <privacy>Privacy Policy</privacy>.', {
                  terms: (text) => (
                    <Text
                      className="text-brand"
                      onPress={() => void openLegalPage(TERMS_OF_SERVICE_URL)}
                    >
                      {text}
                    </Text>
                  ),
                  privacy: (text) => (
                    <Text
                      className="text-brand"
                      onPress={() => void openLegalPage(PRIVACY_POLICY_URL)}
                    >
                      {text}
                    </Text>
                  ),
                })}
              </Text>
            </View>
            <Switch
              accessibilityLabel={t('I accept the Terms and Privacy Policy')}
              value={terms}
              onValueChange={setTerms}
            />
          </View>

          <View className="rounded-xl border border-border bg-card p-4">
            <View className="flex-row items-center justify-between gap-4">
              <View className="flex-1">
                <Text className="text-base font-medium text-text-primary">{t('Health data')}</Text>
                <Text className="mt-1 text-sm text-text-muted">
                  {t('I consent to processing health and biometric data for coaching.')}
                </Text>
              </View>
              <Switch
                accessibilityLabel={t('I consent to processing health and biometric data')}
                value={health}
                onValueChange={setHealth}
              />
            </View>

            <Pressable
              hitSlop={12}
              accessibilityRole="button"
              accessibilityState={{ expanded: showHealthDataTypes }}
              className="mt-3"
              onPress={() => setShowHealthDataTypes((prev) => !prev)}
            >
              <Text className="text-sm font-medium text-brand">
                {showHealthDataTypes ? t('Hide what we read') : t('What we read')}
              </Text>
            </Pressable>

            {showHealthDataTypes ? (
              <View className="mt-2 gap-1.5">
                {HEALTH_DATA_TYPES_READ.map((label) => (
                  <Text key={label} className="text-sm text-text-muted">
                    {'•'} {label}
                  </Text>
                ))}
              </View>
            ) : null}
          </View>

          <View className="rounded-xl border border-border bg-card p-4">
            <View className="flex-row items-center justify-between gap-4">
              <View className="flex-1">
                <Text className="text-base font-medium text-text-primary">
                  {t('Sharing data with {provider}', { provider: AI_PROVIDER_NAME })}
                </Text>
                <Text className="mt-1 text-sm text-text-muted">
                  {t('{summary} I agree.', { summary: AI_CONSENT_SUMMARY })}
                </Text>
              </View>
              <Switch
                testID="consent-ai-switch"
                accessibilityLabel={t('I agree to sharing my data with {provider}', {
                  provider: AI_PROVIDER_NAME,
                })}
                value={ai}
                onValueChange={setAi}
              />
            </View>

            <Pressable
              hitSlop={12}
              accessibilityRole="button"
              accessibilityState={{ expanded: showAiData }}
              className="mt-3"
              onPress={() => setShowAiData((prev) => !prev)}
            >
              <Text className="text-sm font-medium text-brand">
                {showAiData ? t('Hide what we send') : t('What we send')}
              </Text>
            </Pressable>

            {showAiData ? (
              <View className="mt-2">
                <AiConsentDetails />
              </View>
            ) : null}
          </View>
        </View>

        {error ? (
          <Text accessibilityLiveRegion="polite" className="mt-4 text-sm text-danger">
            {error}
          </Text>
        ) : null}

        <Button
          className="mt-8"
          label={t('Continue')}
          disabled={!terms || !health || !ai}
          loading={busy}
          onPress={() => void onContinue()}
        />
        <AccountExit signOutLabel={t('Don’t agree and sign out')} />
      </ScrollView>
    </SafeAreaView>
  );
}
