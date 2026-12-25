/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md · designed-as-app */
import { Stack } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import type { ScrollViewInstance } from 'react-native';
import { SafeAreaView } from 'react-native-screens/experimental';

import { useAuth } from '@/src/auth/AuthContext';
import { Button } from '@/src/components/Button';
import { Skeleton } from '@/src/components/Skeleton';
import { trackPaywallEvent } from '@/src/features/subscriptions/analytics';
import {
  formatProviderSubscriptionStatus,
  formatRenewalNotice,
} from '@/src/features/subscriptions/adapters';
import {
  canAcquireNativeSubscription,
  isOfficialHostedInstance,
} from '@/src/features/subscriptions/gating';
import {
  BILLING_SUPPORT_EMAIL,
  openExternalUrl,
  storeManagementUrl,
} from '@/src/features/subscriptions/links';
import { PlanChooser } from '@/src/features/subscriptions/PlanChooser';
import { isRevenueCatAvailable } from '@/src/features/subscriptions/revenueCat';
import {
  AutoRenewTerms,
  FeedbackBanner,
  LegalLinks,
  RestoreRow,
} from '@/src/features/subscriptions/SubscriptionChrome';
import type { SubscriptionProvider } from '@/src/features/subscriptions/types';
import { useStoreOfferings } from '@/src/features/subscriptions/useSubscriptions';
import { usePurchaseFlow } from '@/src/features/subscriptions/usePurchaseFlow';
import { useThemeColors } from '@/src/theme/useThemeColors';
import { useTabScrollPadding } from '@/src/hooks/useTabScrollPadding';
import { t } from '@/src/i18n';

const providerLabels: Record<SubscriptionProvider, string> = {
  APPLE: t('Apple App Store'),
  GOOGLE: 'Google Play',
  STRIPE: t('Coach Watts web'),
};

export default function SubscriptionScreen() {
  const theme = useThemeColors();
  const tabBottomPad = useTabScrollPadding();
  const { instanceUrl } = useAuth();
  const hosted = isOfficialHostedInstance(instanceUrl);
  const acquisitionEnabled = canAcquireNativeSubscription(instanceUrl);
  const rcAvailable = isRevenueCatAvailable();

  const {
    summary,
    operation,
    busyPackageId,
    feedback,
    setFeedback,
    purchase,
    restore,
    isRestoring,
  } = usePurchaseFlow('settings');
  const offerings = useStoreOfferings(acquisitionEnabled && !summary.data?.acquisitionSuppressed);
  const scrollRef = useRef<ScrollViewInstance>(null);

  useEffect(() => {
    if (acquisitionEnabled) trackPaywallEvent('paywall_viewed', { source: 'settings' });
  }, [acquisitionEnabled]);

  // The banner lives at the top of the scroll; bring it into view when it changes
  // so a purchase result is never announced off-screen.
  useEffect(() => {
    if (feedback) scrollRef.current?.scrollTo({ y: 0, animated: true });
  }, [feedback]);

  const openLink = async (url: string) => {
    const result = await openExternalUrl(url);
    if (!result.ok) setFeedback({ type: 'error', text: result.message });
  };

  const currentTier = summary.data?.tier ?? 'FREE';
  const hasSubscriptions = (summary.data?.subscriptions.length ?? 0) > 0;
  const showPlans = acquisitionEnabled && !summary.data?.acquisitionSuppressed;

  return (
    <>
      <Stack.Screen options={{ title: t('Subscription') }} />
      <SafeAreaView
        testID="subscription-screen"
        style={{ flex: 1, backgroundColor: theme.surface }}
      >
        <ScrollView
          ref={scrollRef}
          className="flex-1 bg-surface"
          contentContainerClassName="content-column px-6 pt-5"
          contentContainerStyle={{ paddingBottom: tabBottomPad }}
          refreshControl={
            <RefreshControl
              refreshing={summary.isRefetching || offerings.isRefetching}
              onRefresh={() => {
                void summary.refetch();
                if (showPlans) void offerings.refetch();
              }}
              tintColor={theme.brandOnSurface}
            />
          }
        >
          {feedback ? (
            <FeedbackBanner feedback={feedback} onDismiss={() => setFeedback(null)} />
          ) : null}

          {/* Current Access */}
          <View className="rounded-2xl border border-border bg-card p-5">
            <Text
              accessibilityRole="header"
              className="text-xs font-semibold uppercase tracking-widest text-text-muted"
            >
              {t('Current access')}
            </Text>
            {summary.isLoading ? (
              <View className="mt-4 gap-3">
                <Skeleton className="h-8 w-32" />
                <Skeleton className="h-4 w-48" />
                <Skeleton className="h-10 w-full rounded-xl" />
              </View>
            ) : null}
            {summary.isError ? (
              <View className="mt-3 rounded-xl border border-danger/40 bg-tint-error p-3">
                <Text className="text-sm text-danger">
                  {t('Could not load subscription status.')}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  className="mt-2"
                  hitSlop={8}
                  onPress={() => void summary.refetch()}
                >
                  <Text className="text-sm font-semibold text-brand">{t('Retry')}</Text>
                </Pressable>
              </View>
            ) : null}

            {summary.data ? (
              <>
                <View className="mt-2 flex-row items-center justify-between">
                  <Text className="text-2xl font-bold text-text-primary">
                    {currentTier === 'PRO'
                      ? t('Pro Plan')
                      : currentTier === 'SUPPORTER'
                        ? t('Supporter Plan')
                        : t('Free Plan')}
                  </Text>
                  {currentTier !== 'FREE' ? (
                    <View className="rounded-full border border-brand/30 bg-brand/15 px-3 py-1">
                      <Text className="text-xs font-semibold text-brand">{t('Active Member')}</Text>
                    </View>
                  ) : null}
                </View>

                {summary.data.subscriptions.map((item) => {
                  const statusInfo = formatProviderSubscriptionStatus(item.status);
                  const renewalNotice = formatRenewalNotice(item.autoRenew, item.entitlementEnd);
                  const manageUrl = storeManagementUrl(item.provider, item.managementUrl);
                  return (
                    <View
                      key={`${item.provider}:${item.productId}`}
                      className="mt-4 border-t border-border pt-4"
                    >
                      <View className="flex-row items-center justify-between gap-3">
                        <Text className="flex-1 font-semibold text-text-primary">
                          {providerLabels[item.provider]}
                        </Text>
                        <Text className={`text-xs font-medium ${statusInfo.colorClass}`}>
                          {statusInfo.label}
                        </Text>
                      </View>

                      {renewalNotice ? (
                        <Text className="mt-1 text-sm text-text-muted">{renewalNotice}</Text>
                      ) : null}

                      {manageUrl ? (
                        <Button
                          className="mt-3"
                          label={
                            statusInfo.isUrgent
                              ? t('Update payment method')
                              : t('Manage subscription')
                          }
                          variant={statusInfo.isUrgent ? 'primary' : 'secondary'}
                          onPress={() => void openLink(manageUrl)}
                        />
                      ) : (
                        <Text className="mt-2 text-sm leading-5 text-text-muted">
                          {t(
                            'This subscription is billed outside the app. Sign in to your Coach Watts account in a web browser to change or cancel it.',
                          )}
                        </Text>
                      )}
                    </View>
                  );
                })}

                {/* Paid tier with no store record — access came from the web app. */}
                {!hasSubscriptions && currentTier !== 'FREE' ? (
                  <View className="mt-4 border-t border-border pt-4">
                    <Text className="font-semibold text-text-primary">{t('Coach Watts Web')}</Text>
                    <Text className="mt-1 text-sm leading-5 text-text-muted">
                      {t(
                        'Your subscription was activated outside the app, so billing and renewal are handled there. Sign in to your Coach Watts account in a web browser to change or cancel it.',
                      )}
                    </Text>
                  </View>
                ) : null}

                {!hasSubscriptions && currentTier === 'FREE' ? (
                  <Text className="mt-2 text-sm leading-5 text-text-muted">
                    {acquisitionEnabled
                      ? t(
                          'Upgrade to Supporter or Pro to unlock personalized workout plans, recovery tracking, and unlimited AI coaching.',
                        )
                      : t('Your account is on the free plan.')}
                  </Text>
                ) : null}
              </>
            ) : null}
          </View>

          {summary.data?.hasCollision ? (
            <View className="mt-4 rounded-xl border border-modify/40 bg-modify/10 p-4">
              <Text className="font-semibold text-text-primary">
                {t('Multiple active subscriptions')}
              </Text>
              <Text className="mt-1 text-sm leading-5 text-text-muted">
                {t(
                  'Your highest tier is active. Manage the subscription you no longer want with its provider above; Coach Watts will not cancel it automatically.',
                )}
              </Text>
            </View>
          ) : null}

          {!hosted ? (
            <View className="mt-6 rounded-xl border border-border bg-card p-4">
              <Text className="font-semibold text-text-primary">
                {t('Managed by this instance')}
              </Text>
              <Text className="mt-2 text-sm leading-5 text-text-muted">
                {t(
                  'Store purchases and restores are available only on the official hosted Coach Watts service. This screen shows access reported by your current instance.',
                )}
              </Text>
            </View>
          ) : null}

          {acquisitionEnabled && summary.data?.acquisitionSuppressed ? (
            <View className="mt-6 rounded-xl border border-border bg-card p-4">
              <Text className="font-semibold text-text-primary">
                {t('Web subscription active')}
              </Text>
              <Text className="mt-2 text-sm leading-5 text-text-muted">
                {t(
                  'In-app purchases stay disabled while your subscription is billed outside the app. Sign in to your Coach Watts account in a web browser to change or cancel it.',
                )}
              </Text>
            </View>
          ) : null}

          {showPlans ? (
            <View className="mt-8">
              <Text accessibilityRole="header" className="text-2xl font-bold text-text-primary">
                {currentTier === 'FREE' ? t('Choose a plan') : t('Change plan')}
              </Text>
              <Text className="mt-1 text-sm leading-5 text-text-muted">
                {t(
                  'Charged to your Apple ID or Google Play account. Subscriptions renew automatically unless canceled before renewal.',
                )}
              </Text>

              <PlanChooser
                packages={offerings.data}
                summary={summary.data}
                isLoading={offerings.isLoading}
                error={offerings.isError ? offerings.error : null}
                busyPackageId={busyPackageId}
                busy={Boolean(operation)}
                storeConfigured={rcAvailable}
                onPurchase={(pkg, kind) => void purchase(pkg, kind)}
                onRetry={() => void offerings.refetch()}
              />

              <AutoRenewTerms />
            </View>
          ) : null}

          {acquisitionEnabled && rcAvailable ? (
            <RestoreRow
              restoring={isRestoring}
              disabled={Boolean(operation)}
              onRestore={() => void restore()}
            />
          ) : null}

          {operation && !isRestoring ? (
            <Text className="mt-3 text-center text-xs text-text-muted">{operation}</Text>
          ) : null}

          <View className="mt-6 items-center">
            <Pressable
              testID="subscription-billing-support"
              accessibilityRole="link"
              accessibilityLabel={t('Contact billing support')}
              hitSlop={8}
              onPress={() =>
                void openLink(`mailto:${BILLING_SUPPORT_EMAIL}?subject=Billing%20Support`)
              }
            >
              <Text className="text-sm font-semibold text-brand">
                {t('Need help with billing?')}
              </Text>
            </Pressable>
          </View>

          <LegalLinks onOpen={(url) => void openLink(url)} />
        </ScrollView>
      </SafeAreaView>
    </>
  );
}
