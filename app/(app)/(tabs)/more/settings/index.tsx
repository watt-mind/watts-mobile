/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md · designed-as-app */
import { router, type Href, Stack } from 'expo-router';
import type { SFSymbol } from 'expo-symbols';
import { useState, useEffect, type ReactNode } from 'react';
import { Alert, AppState, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-screens/experimental';

import { useAuth } from '@/src/auth/AuthContext';
import { friendlyError } from '@/src/api/errors';
import { AppSymbol } from '@/src/components/AppSymbol';
import { subscriptionRowDetail } from '@/src/features/account/menuDetails';
import { withdrawAiConsent } from '@/src/features/ai-consent/aiConsent';
import { AI_CONSENT_SUMMARY, AI_PROVIDER_NAME } from '@/src/features/ai-consent/copy';
import { useAiConsent } from '@/src/features/ai-consent/useAiConsent';
import { canAcquireNativeSubscription } from '@/src/features/subscriptions/gating';
import { useSubscriptionSummary } from '@/src/features/subscriptions/useSubscriptions';
import { bumpHealthSyncGeneration } from '@/src/features/health/orchestrator';
import { getHealthAuthStatus } from '@/src/features/log/healthAuth';
import { logTabPreferenceLabel } from '@/src/features/log/logTabPreference';
import { useLogTabPreference } from '@/src/features/log/useLogTabPreference';
import {
  dangerZoneWebPath,
  isNutritionTrackingEnabled,
  profileSettingsWebPath,
} from '@/src/features/profile/mapProfile';
import { useAthleteProfileQuery } from '@/src/features/profile/useProfile';
import { themePreferenceLabel } from '@/src/theme/themePreference';
import { Colors } from '@/src/theme/colors';
import { useThemeColors } from '@/src/theme/useThemeColors';
import { useThemePreference } from '@/src/theme/useThemePreference';
import { confirmAccountDeletion } from '@/src/features/account/confirmAccountDeletion';
import { openInstanceWeb } from '@/src/features/account/openInstanceWeb';
import { connectedAppsHubDetail } from '@/src/features/integrations/mapCatalog';
import { useIntegrationStatus } from '@/src/features/integrations/useIntegrationStatus';
import { useTabScrollPadding } from '@/src/hooks/useTabScrollPadding';
import { APP_HREFS } from '@/src/linking/appHrefs';
import { currentLocale, t } from '@/src/i18n';
import { LOCALE_NAMES } from '@/src/i18n/locales';

function RowIcon({ sf, isDestructive = false }: { sf: SFSymbol; isDestructive?: boolean }) {
  const theme = useThemeColors();
  return (
    <View className="mr-3 h-5 w-5 items-center justify-center">
      <AppSymbol
        sf={sf}
        size={18}
        tintColor={isDestructive ? Colors.danger : theme.textMuted}
        fallback=""
      />
    </View>
  );
}

function Chevron() {
  const theme = useThemeColors();
  return <AppSymbol sf="chevron.right" size={14} tintColor={theme.textMuted} fallback="›" />;
}

/** Marks rows that hand off to the browser so leaving the app is never a surprise. */
function ExternalMark() {
  const theme = useThemeColors();
  return <AppSymbol sf="arrow.up.right" size={13} tintColor={theme.textMuted} fallback="↗" />;
}

/**
 * `index` is the Settings stack's `unstable_settings.anchor`, so when it's
 * pushed from the More root it becomes the sole/first entry in this stack's
 * own navigation state — the auto-generated header back button only looks at
 * that local state, not the parent tree, so it never appears. Supply an
 * explicit one, matching the fallback pattern already used in
 * settings/notifications.tsx.
 */
function goBackToMore() {
  if (router.canGoBack()) {
    router.back();
    return;
  }
  router.replace('/(app)/(tabs)/more' as Href);
}

/** Only a handful of preferences are device-local; the rest follow the account. */
function DeviceTag() {
  return (
    <Text className="ml-2 shrink-0 text-[11px] font-semibold uppercase tracking-wider text-text-muted">
      {t('This device')}
    </Text>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View className="mt-8">
      <Text
        accessibilityRole="header"
        className="mb-2 text-xs font-semibold uppercase tracking-widest text-text-muted"
      >
        {title}
      </Text>
      <View className="overflow-hidden rounded-xl border border-border bg-card">{children}</View>
    </View>
  );
}

function MenuRow({
  title,
  detail,
  sf,
  onPress,
  showChevron = true,
  isLast = false,
  isExternal = false,
  isDeviceLocal = false,
  isDestructive = false,
  testID,
}: {
  title: string;
  detail?: string;
  sf: SFSymbol;
  onPress?: () => void;
  showChevron?: boolean;
  isLast?: boolean;
  isExternal?: boolean;
  isDeviceLocal?: boolean;
  isDestructive?: boolean;
  testID?: string;
}) {
  const body = (
    <View
      className={`flex-row items-center px-4 py-3.5 ${isLast ? '' : 'border-b border-border/80'}`}
    >
      <RowIcon sf={sf} isDestructive={isDestructive} />
      <View className="min-w-0 flex-1">
        <Text
          className={`text-base font-medium ${isDestructive ? 'text-danger' : 'text-text-primary'}`}
        >
          {title}
        </Text>
        {detail ? (
          <Text className="mt-0.5 text-sm text-text-muted" numberOfLines={2}>
            {detail}
          </Text>
        ) : null}
      </View>
      {isDeviceLocal ? <DeviceTag /> : null}
      {showChevron && !isDestructive ? (
        <View className="ml-2">{isExternal ? <ExternalMark /> : <Chevron />}</View>
      ) : null}
    </View>
  );

  if (!onPress) {
    return body;
  }

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityValue={{ text: detail }}
      className="active:opacity-80"
      onPress={onPress}
    >
      {body}
    </Pressable>
  );
}

export default function SettingsScreen() {
  const theme = useThemeColors();
  const renderHeaderLeft = () => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('Back')}
      hitSlop={12}
      onPress={goBackToMore}
      style={{
        minWidth: 44,
        minHeight: 44,
        alignItems: 'center',
        justifyContent: 'center',
        marginLeft: Platform.OS === 'ios' ? -6 : 0,
      }}
    >
      <AppSymbol sf="chevron.left" size={22} tintColor={theme.textPrimary} fallback="←" />
    </Pressable>
  );

  const { instanceUrl, user, signOut } = useAuth();
  const { identity: aiConsentIdentity } = useAiConsent();
  const { data: athleteProfile } = useAthleteProfileQuery();
  const nutritionEnabled = isNutritionTrackingEnabled(athleteProfile);
  const { preference: logTabPreference } = useLogTabPreference();
  const { preference: themePreference } = useThemePreference();
  const {
    rows: integrationRows,
    isLoading: integrationsLoading,
    isError: integrationsError,
  } = useIntegrationStatus();
  const connectedAppsDetail = connectedAppsHubDetail(integrationRows, {
    isLoading: integrationsLoading,
    isError: integrationsError,
  });
  const subscriptionQuery = useSubscriptionSummary();
  const tabBottomPad = useTabScrollPadding();
  const [healthStatus, setHealthStatus] = useState<string>(t('Checking…'));
  // Name the platform the athlete actually recognises rather than our pipe name.
  const healthPlatformLabel = Platform.OS === 'ios' ? 'Apple Health' : 'Health Connect';

  useEffect(() => {
    let active = true;

    const updateStatus = async () => {
      try {
        const result = await getHealthAuthStatus();
        if (!active) return;
        if (result.status === 'connected' || result.status === 'unnecessary') {
          setHealthStatus(t('Connected'));
        } else if (result.status === 'partially_connected') {
          setHealthStatus(t('Partially connected'));
        } else if (result.status === 'should_request' || result.status === 'not_connected') {
          setHealthStatus(t('Not connected'));
        } else {
          setHealthStatus(t('Not available'));
        }
      } catch {
        if (active) {
          setHealthStatus(t('Not available'));
        }
      }
    };

    void updateStatus();

    const subscription = AppState.addEventListener('change', (nextAppState) => {
      if (nextAppState === 'active') {
        void updateStatus();
      }
    });

    return () => {
      active = false;
      subscription.remove();
    };
  }, []);

  const openWebPath = async (path: string) => {
    const opened = await openInstanceWeb(instanceUrl, path);
    if (!opened) {
      Alert.alert(
        t('Unable to open browser'),
        t(
          'We could not open your Coach Watts account page because no server is currently connected. Please sign in again and try once more.',
        ),
      );
    }
  };

  const handleInstancePress = () => {
    Alert.alert(
      t('Instance settings'),
      t(
        'You are currently connected to:\n{instanceUrl}\n\nTo connect to a self-hosted instance, you must sign out first.',
        { instanceUrl },
      ),
      [
        { text: t('Cancel'), style: 'cancel' },
        {
          text: t('Sign out & change'),
          style: 'destructive',
          onPress: () => {
            signOut()
              .then(() => router.replace('/(auth)/instance'))
              .catch((err: unknown) =>
                Alert.alert(t('Could not sign out'), friendlyError(err, t('Please try again.'))),
              );
          },
        },
      ],
    );
  };

  const handleAiConsentPress = (identity: string) => {
    Alert.alert(
      t('AI data sharing'),
      t(
        '{summary}\n\nIf you withdraw your permission, AI coaching stops for your account, you can’t use this app until you allow it again, and Health Sync stops. Your data stays in your account until you delete it.',
        { summary: AI_CONSENT_SUMMARY },
      ),
      [
        { text: t('Keep allowed'), style: 'cancel' },
        {
          text: t('Withdraw permission'),
          style: 'destructive',
          onPress: () => {
            withdrawAiConsent(identity)
              // After the withdrawal is stored: a pass that starts in between is cancelled too.
              .then(bumpHealthSyncGeneration)
              .catch(() => Alert.alert(t('Could not save your choice'), t('Please try again.')));
          },
        },
      ],
    );
  };

  return (
    <>
      <Stack.Screen
        options={{
          title: t('Settings'),
          headerShown: true,
          headerLeft: renderHeaderLeft,
        }}
      />
      <SafeAreaView testID="settings-screen" style={{ flex: 1, backgroundColor: theme.surface }}>
        <ScrollView
          className="flex-1 bg-surface"
          contentContainerClassName="px-6 pt-4"
          contentContainerStyle={{ paddingBottom: tabBottomPad }}
        >
          <Text className="text-sm text-text-muted">
            {t('Preferences follow your account unless marked “This device”.')}
          </Text>

          <Section title={t('Data sources')}>
            <MenuRow
              testID="more-health-sync"
              title={healthPlatformLabel}
              detail={healthStatus}
              sf="heart"
              onPress={() => router.push(APP_HREFS.settingsHealth as Href)}
            />
            <MenuRow
              title={t('Connected apps')}
              detail={connectedAppsDetail}
              sf="link.circle"
              onPress={() => router.push(APP_HREFS.settingsConnectedApps as Href)}
              isLast
            />
          </Section>

          <Section title={t('Preferences')}>
            <MenuRow
              title={t('Appearance')}
              detail={themePreferenceLabel(themePreference)}
              sf="circle.lefthalf.filled"
              onPress={() => router.push('/(app)/(tabs)/more/settings/appearance' as Href)}
              isDeviceLocal
            />
            <MenuRow
              testID="settings-language"
              title={t('Language')}
              detail={LOCALE_NAMES[currentLocale()]}
              sf="globe"
              onPress={() => router.push('/(app)/(tabs)/more/settings/language' as Href)}
            />
            <MenuRow
              title={t('Units & locale')}
              sf="ruler"
              onPress={() => router.push('/(app)/(tabs)/more/settings/units' as Href)}
            />
            <MenuRow
              title={t('Notifications')}
              detail={t('Push & email alerts')}
              sf="bell"
              onPress={() => router.push('/(app)/(tabs)/more/settings/notifications' as Href)}
            />
            <MenuRow
              title={t('Default log view')}
              detail={logTabPreferenceLabel(logTabPreference, nutritionEnabled)}
              sf="list.bullet.rectangle"
              onPress={() => router.push(APP_HREFS.settingsLog as Href)}
              isDeviceLocal
            />
            <MenuRow
              title={t('Nutrition tracking')}
              detail={nutritionEnabled ? t('On') : t('Off')}
              sf="leaf"
              onPress={() => router.push(APP_HREFS.settingsNutrition as Href)}
              isLast
            />
          </Section>

          <Section title={t('Coaching')}>
            <MenuRow
              title={t('Coach persona')}
              detail={t('Nickname, tone, About me')}
              sf="bubble.left.and.bubble.right"
              onPress={() => router.push('/(app)/(tabs)/more/settings/coach' as Href)}
            />
            <MenuRow
              testID="settings-sports"
              title={t('Sports & thresholds')}
              detail={t('Per-sport FTP, LTHR, Max HR')}
              sf="figure.run"
              onPress={() => router.push(APP_HREFS.settingsSports as Href)}
              isLast
            />
          </Section>

          <Section title={t('Account')}>
            <MenuRow
              title={t('Subscription')}
              detail={subscriptionRowDetail(subscriptionQuery.data, {
                isLoading: subscriptionQuery.isLoading,
                isError: subscriptionQuery.isError,
                canPurchase: canAcquireNativeSubscription(instanceUrl),
              })}
              sf="creditcard"
              onPress={() => router.push(APP_HREFS.settingsSubscription as Href)}
            />
            {aiConsentIdentity ? (
              <MenuRow
                testID="settings-ai-consent"
                title={t('AI data sharing')}
                detail={t('Allowed · {provider}', { provider: AI_PROVIDER_NAME })}
                sf="sparkles"
                onPress={() => handleAiConsentPress(aiConsentIdentity)}
                isDeviceLocal
              />
            ) : null}
            <MenuRow
              title={t('Server')}
              detail={instanceUrl ?? t('Not set')}
              sf="link"
              onPress={() => handleInstancePress()}
            />
            <MenuRow
              title={t('Manage account on the web')}
              sf="globe"
              onPress={() => void openWebPath(profileSettingsWebPath())}
              isExternal
            />
            <MenuRow
              title={t('Export my data')}
              sf="square.and.arrow.up"
              onPress={() => void openWebPath(dangerZoneWebPath())}
              isExternal
            />
            <MenuRow
              title={t('Delete account')}
              sf="trash"
              onPress={() => confirmAccountDeletion({ instanceUrl, user })}
              isDestructive
              isLast
            />
          </Section>
        </ScrollView>
      </SafeAreaView>
    </>
  );
}
