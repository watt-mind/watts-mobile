/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md · designed-as-app */
import { useAnnounce } from '@/src/hooks/useAnnounce';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Share, Text, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { SafeAreaView } from 'react-native-screens/experimental';

import { AnimatedPressable } from '@/src/components/AnimatedPressable';
import { AppSymbol } from '@/src/components/AppSymbol';
import { Button } from '@/src/components/Button';
import { Skeleton } from '@/src/components/Skeleton';
import { copyText } from '@/src/features/referrals/copyText';
import { useMyReferral } from '@/src/features/referrals/useMyReferral';
import { hapticError, hapticLight, hapticSuccess } from '@/src/lib/haptics';
import { useThemeColors } from '@/src/theme/useThemeColors';
import { t, tn } from '@/src/i18n';

/** QR modules stay pure B/W for scanner reliability (DESIGN.md exception). */
const QR_MODULE_DARK = '#000000';
const QR_MODULE_LIGHT = '#ffffff';

export default function InviteFriendsScreen() {
  const theme = useThemeColors();
  const { data, isLoading, isError, refetch, isFetching } = useMyReferral(true);
  const [copied, setCopied] = useState<'link' | 'code' | null>(null);

  useAnnounce(copied ? t('Copied') : null, { android: true });

  useEffect(() => {
    if (isError) hapticError();
  }, [isError]);

  const onCopyLink = async () => {
    if (!data?.shareUrl) return;
    hapticLight();
    const how = await copyText(data.shareUrl);
    if (how === 'clipboard') {
      setCopied('link');
      hapticSuccess();
    }
  };

  const onCopyCode = async () => {
    if (!data?.code) return;
    hapticLight();
    const how = await copyText(data.code);
    if (how === 'clipboard') {
      setCopied('code');
      hapticSuccess();
    }
  };

  const onShare = async () => {
    if (!data?.shareUrl) return;
    hapticLight();
    await Share.share({
      message: t('Join me on Coach Watts — adaptive training coaching:\n{shareUrl}', {
        shareUrl: data.shareUrl,
      }),
      url: data.shareUrl,
    });
  };

  return (
    <SafeAreaView
      testID="invite-screen"
      edges={{ top: true, bottom: true }}
      style={{ flex: 1, backgroundColor: theme.surface }}
    >
      <View className="flex-row items-center px-4 pb-2 pt-2">
        <AnimatedPressable
          accessibilityRole="button"
          accessibilityLabel={t('Back')}
          hitSlop={12}
          className="h-10 w-10 items-center justify-center rounded-full"
          onPress={() => router.back()}
        >
          <AppSymbol sf="chevron.left" size={20} tintColor={theme.textPrimary} fallback="‹" />
        </AnimatedPressable>
        <Text
          accessibilityRole="header"
          className="ml-1 flex-1 text-2xl font-semibold text-text-primary"
        >
          {t('Invite a friend')}
        </Text>
      </View>

      <ScrollView
        className="flex-1"
        contentContainerClassName="px-6 pb-10 pt-2"
        contentContainerStyle={{ flexGrow: 1 }}
      >
        <Text className="text-sm leading-5 text-text-muted">
          {t(
            'Show this QR at the gym or share the link. Friends create a Coach Watts account from your invite.',
          )}
        </Text>

        {isLoading ? (
          <View className="mt-8 items-center">
            <View className="rounded-3xl border border-border bg-card p-5">
              <Skeleton className="h-[220px] w-[220px] rounded-2xl" />
            </View>
            <Skeleton className="mt-6 h-3 w-16" />
            <Skeleton className="mt-2 h-8 w-44" />
            <Text className="mt-4 text-sm text-text-muted">{t('Preparing your invite…')}</Text>
          </View>
        ) : null}

        {isError ? (
          <View className="mt-10 rounded-xl border border-danger/40 bg-tint-error p-4">
            <Text className="text-base font-medium text-danger">{t('Couldn’t load invite')}</Text>
            <Text className="mt-1 text-sm text-danger">
              {t('Check your connection and try again.')}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('Retry')}
              hitSlop={8}
              className="mt-3 self-start"
              onPress={() => void refetch()}
            >
              <Text className="text-sm font-semibold text-brand">
                {isFetching ? t('Retrying…') : t('Retry')}
              </Text>
            </Pressable>
          </View>
        ) : null}

        {data ? (
          <View className="mt-8 items-center">
            <View
              testID="invite-qr"
              className="rounded-3xl border border-border bg-card p-5"
              accessibilityLabel={t('Invite QR code')}
            >
              <View className="rounded-2xl p-2" style={{ backgroundColor: QR_MODULE_LIGHT }}>
                <QRCode
                  value={data.shareUrl}
                  size={220}
                  backgroundColor={QR_MODULE_LIGHT}
                  color={QR_MODULE_DARK}
                  ecl="M"
                />
              </View>
            </View>

            <AnimatedPressable
              testID="invite-code"
              accessibilityRole="button"
              accessibilityLabel={t('Invite code {code}. Double tap to copy.', { code: data.code })}
              hitSlop={8}
              className="mt-6"
              onPress={() => void onCopyCode()}
            >
              <Text className="text-center text-xs font-semibold uppercase tracking-widest text-text-muted">
                {t('Code')}
              </Text>
              <Text className="mt-1 text-center font-mono text-2xl font-bold tracking-widest text-brand">
                {data.code}
              </Text>
              <Text className="mt-1 text-center text-xs text-text-muted">
                {copied === 'code' ? t('Copied') : t('Tap to copy')}
              </Text>
            </AnimatedPressable>

            {data.stats.attributedCount > 0 ? (
              <Text className="mt-4 text-center text-sm text-text-muted">
                {tn(
                  data.stats.attributedCount,
                  '{count} friend joined via your link',
                  '{count} friends joined via your link',
                )}
              </Text>
            ) : null}

            <View className="mt-8 w-full gap-3">
              <Button
                testID="invite-share"
                label={t('Share link')}
                onPress={() => void onShare()}
              />
              <Button
                testID="invite-copy-link"
                label={copied === 'link' ? t('Link copied') : t('Copy link')}
                variant="secondary"
                onPress={() => void onCopyLink()}
              />
            </View>
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}
