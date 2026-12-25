/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md · designed-as-app */
import Constants from 'expo-constants';
import { router, type Href } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useState, type ReactNode } from 'react';
import { Alert, Platform, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-screens/experimental';

import { useAuth } from '@/src/auth/AuthContext';
import { AppIcon, type IconName } from '@/src/components/AppIcon';
import {
  inviteRowDetail,
  notificationsRowDetail,
  subscriptionRowDetail,
} from '@/src/features/account/menuDetails';
import {
  helpCenterWebPath,
  PRIVACY_POLICY_URL,
  SUPPORT_URL,
  TERMS_OF_SERVICE_URL,
} from '@/src/features/account/paths';
import { useNotificationsQuery } from '@/src/features/notifications/useNotifications';
import { canAcquireNativeSubscription } from '@/src/features/subscriptions/gating';
import { openExternalUrl } from '@/src/features/subscriptions/links';
import { useSubscriptionSummary } from '@/src/features/subscriptions/useSubscriptions';
import { useTabScrollPadding } from '@/src/hooks/useTabScrollPadding';
import { APP_HREFS } from '@/src/linking/appHrefs';
import { DynamicTypeRules } from '@/src/theme/typography';
import { useThemeColors } from '@/src/theme/useThemeColors';
import { openInstanceWeb } from '@/src/features/account/openInstanceWeb';
import { canUseAthleteReferralShare } from '@/src/features/referrals/isHostedReferralInstance';
import { useMyReferral } from '@/src/features/referrals/useMyReferral';
import { t } from '@/src/i18n';

function appVersionLabel(): string {
  const version = Constants.expoConfig?.version ?? '0.1.0';
  const build =
    Constants.nativeBuildVersion ??
    (Platform.OS === 'android'
      ? Constants.expoConfig?.android?.versionCode
      : Constants.expoConfig?.ios?.buildNumber);
  return build ? `v${version} (${build})` : `v${version}`;
}

function RowIcon({ icon, isDestructive = false }: { icon: IconName; isDestructive?: boolean }) {
  const theme = useThemeColors();
  return (
    <View className="mr-3 h-5 w-5 items-center justify-center">
      <AppIcon
        name={icon}
        size={18}
        tintColor={isDestructive ? theme.dangerOnSurface : theme.textMuted}
      />
    </View>
  );
}

function Chevron() {
  const theme = useThemeColors();
  return <AppIcon name="caret-right" size={14} tintColor={theme.textMuted} />;
}

/** Marks rows that hand off to the browser so leaving the app is never a surprise. */
function ExternalMark() {
  const theme = useThemeColors();
  return <AppIcon name="arrow-up-right" size={13} tintColor={theme.textMuted} />;
}

function AthleteAvatar({ name }: { name?: string | null }) {
  const initials =
    (name ?? 'A')
      .split(' ')
      .map((part) => part[0])
      .filter(Boolean)
      .slice(0, 2)
      .join('')
      .toUpperCase() || 'A';

  return (
    <View className="h-12 w-12 items-center justify-center rounded-full border border-brand/40 bg-brand/20">
      <Text
        className="text-base font-bold text-brand"
        maxFontSizeMultiplier={DynamicTypeRules.maxFontSizeMultiplierBadge}
      >
        {initials}
      </Text>
    </View>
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
  icon,
  onPress,
  showChevron = true,
  isLast = false,
  isDestructive = false,
  isExternal = false,
  testID,
}: {
  title: string;
  detail?: string;
  icon: IconName;
  onPress?: () => void;
  showChevron?: boolean;
  isLast?: boolean;
  isDestructive?: boolean;
  isExternal?: boolean;
  testID?: string;
}) {
  const body = (
    <View
      className={`flex-row items-center px-4 py-3.5 ${isLast ? '' : 'border-b border-border/80'}`}
    >
      <RowIcon icon={icon} isDestructive={isDestructive} />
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

export default function MoreScreen() {
  const theme = useThemeColors();

  const { user, instanceUrl, signOut, refreshUser } = useAuth();
  const notificationsQuery = useNotificationsQuery();
  const tabBottomPad = useTabScrollPadding();
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const showInviteFriends = canUseAthleteReferralShare(instanceUrl);
  const referralQuery = useMyReferral(showInviteFriends);
  const subscriptionQuery = useSubscriptionSummary();

  const openWeb = async () => {
    await openInstanceWeb(instanceUrl, '/');
  };

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        refreshUser(),
        subscriptionQuery.refetch(),
        notificationsQuery.refetch(),
        showInviteFriends ? referralQuery.refetch() : Promise.resolve(),
      ]);
    } catch {
      // Best-effort refresh — the rows keep their last known detail.
    } finally {
      setRefreshing(false);
    }
  };

  const openExternal = async (url: string) => {
    if (url.startsWith('mailto:')) {
      const result = await openExternalUrl(url);
      if (!result.ok) Alert.alert(t('Contact support'), result.message);
      return;
    }
    await WebBrowser.openBrowserAsync(url);
  };

  const onSignOut = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await signOut();
    } finally {
      setBusy(false);
    }
  };

  const aboutRows = [
    PRIVACY_POLICY_URL
      ? {
          key: 'privacy',
          title: t('Privacy policy'),
          icon: 'shield-check' as const,
          onPress: () => void openExternal(PRIVACY_POLICY_URL),
        }
      : null,
    TERMS_OF_SERVICE_URL
      ? {
          key: 'terms',
          title: t('Terms'),
          icon: 'file-text' as const,
          onPress: () => void openExternal(TERMS_OF_SERVICE_URL),
        }
      : null,
  ].filter((row): row is NonNullable<typeof row> => row != null);

  return (
    <SafeAreaView
      testID="more-screen"
      edges={{ top: true }}
      style={{ flex: 1, backgroundColor: theme.surface }}
    >
      <ScrollView
        className="flex-1 bg-surface"
        contentContainerClassName="content-column px-6 pt-4"
        contentContainerStyle={{ paddingBottom: tabBottomPad }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void onRefresh()}
            tintColor={theme.brandOnSurface}
          />
        }
      >
        <Text accessibilityRole="header" className="text-2xl font-semibold text-text-primary">
          {t('More')}
        </Text>

        {/* Interactive Profile Header Card */}
        <Pressable
          testID="more-athlete-profile"
          accessibilityRole="button"
          accessibilityLabel={t('Athlete profile')}
          accessibilityValue={{ text: user?.name || user?.email || t('Athlete') }}
          className="mt-6 flex-row items-center rounded-xl border border-border bg-card p-4 active:opacity-80"
          onPress={() => router.push(APP_HREFS.athlete as Href)}
        >
          <AthleteAvatar name={user?.name} />
          <View className="ml-3.5 min-w-0 flex-1">
            <Text className="text-lg font-semibold text-text-primary" numberOfLines={1}>
              {user?.name || user?.email || t('Athlete')}
            </Text>
            {user?.email ? (
              <Text className="mt-0.5 text-sm text-text-muted" numberOfLines={1}>
                {user.email}
              </Text>
            ) : null}
            <Text className="mt-1 text-xs font-medium text-brand">
              {t('Body metrics, AI profile & goal ›')}
            </Text>
          </View>
          <View className="ml-2">
            <Chevron />
          </View>
        </Pressable>

        <Section title={t('Your training')}>
          <MenuRow
            title={t('Activity history')}
            detail={t('Completed workouts & analysis')}
            icon="list-bullets"
            onPress={() => router.push(APP_HREFS.activityList as Href)}
          />
          <MenuRow
            title={t('Upcoming workouts')}
            detail={t('Scheduled sessions')}
            icon="calendar-dots"
            onPress={() => router.push(APP_HREFS.upcoming as Href)}
          />
          <MenuRow
            title={t('Events')}
            detail={t('Races & life events')}
            icon="flag"
            onPress={() => router.push(APP_HREFS.eventsList as Href)}
          />
          <MenuRow
            title={t('Goals')}
            detail={t('What you’re training for')}
            icon="trophy"
            onPress={() => router.push(APP_HREFS.goalsList as Href)}
            isLast
          />
        </Section>

        <Section title={t('Account')}>
          <MenuRow
            testID="more-settings"
            title={t('Settings')}
            detail={t('Preferences, integrations & coach')}
            icon="gear-six"
            onPress={() => router.push('/(app)/(tabs)/more/settings' as Href)}
          />
          <MenuRow
            title={t('Notifications')}
            detail={notificationsRowDetail(notificationsQuery.data?.unreadCount, {
              isLoading: notificationsQuery.isLoading,
            })}
            icon="bell"
            onPress={() => router.push('/(app)/(tabs)/more/notifications' as Href)}
          />
          <MenuRow
            testID="more-subscription"
            title={t('Subscription')}
            detail={subscriptionRowDetail(subscriptionQuery.data, {
              isLoading: subscriptionQuery.isLoading,
              isError: subscriptionQuery.isError,
              canPurchase: canAcquireNativeSubscription(instanceUrl),
            })}
            icon="credit-card"
            onPress={() => router.push(APP_HREFS.settingsSubscription as Href)}
            isLast={!showInviteFriends}
          />
          {showInviteFriends ? (
            <MenuRow
              testID="more-invite-friends"
              title={t('Invite a friend')}
              detail={inviteRowDetail(referralQuery.data?.stats.attributedCount)}
              icon="qr-code"
              onPress={() => router.push(APP_HREFS.invite as Href)}
              isLast
            />
          ) : null}
        </Section>

        <Section title={t('Help')}>
          <MenuRow
            title={t('Help center')}
            detail={t('Docs, tickets & community')}
            icon="question"
            onPress={() => void openInstanceWeb(instanceUrl, helpCenterWebPath())}
            isExternal
          />
          {SUPPORT_URL ? (
            <MenuRow
              title={t('Contact support')}
              icon="envelope"
              onPress={() => void openExternal(SUPPORT_URL)}
              isExternal
            />
          ) : null}
          <MenuRow
            title={t('Open on the web')}
            detail={t('Full control room & deep tools')}
            icon="globe"
            onPress={() => void openWeb()}
            isExternal
            isLast
          />
        </Section>

        {aboutRows.length > 0 ? (
          <Section title={t('About')}>
            {aboutRows.map((row, index) => (
              <MenuRow
                key={row.key}
                title={row.title}
                icon={row.icon}
                onPress={row.onPress}
                isExternal
                isLast={index === aboutRows.length - 1}
              />
            ))}
          </Section>
        ) : null}

        <View className="mt-8 overflow-hidden rounded-xl border border-border bg-card">
          <MenuRow
            title={t('Sign out')}
            detail={busy ? t('Signing out…') : t('Disconnect this device')}
            icon="sign-out"
            onPress={() => void onSignOut()}
            isDestructive
            isLast
          />
        </View>

        <Text className="mt-8 text-center text-sm text-text-muted">{appVersionLabel()}</Text>
      </ScrollView>
    </SafeAreaView>
  );
}
