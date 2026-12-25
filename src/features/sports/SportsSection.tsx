import { router, type Href } from 'expo-router';
import { Pressable, Text, View } from 'react-native';

import { friendlyError } from '@/src/api/errors';
import { useAuth } from '@/src/auth/AuthContext';
import { AppIcon } from '@/src/components/AppIcon';
import { Skeleton } from '@/src/components/Skeleton';
import { openInstanceWeb } from '@/src/features/account/openInstanceWeb';
import { useAthleteProfileQuery } from '@/src/features/profile/useProfile';
import { APP_HREFS } from '@/src/linking/appHrefs';
import { useThemeColors } from '@/src/theme/useThemeColors';

import {
  displaySportName,
  sportSettingsWebPath,
  sportTypesSubtitle,
  thresholdSummary,
} from './mapSports';
import { useSportProfilesQuery } from './useSports';
import { t } from '@/src/i18n';

function Chevron() {
  const theme = useThemeColors();
  return <AppIcon name="caret-right" size={14} tintColor={theme.textMuted} />;
}

export function SportsSection() {
  const { instanceUrl } = useAuth();
  const { data: athlete } = useAthleteProfileQuery();
  const { data, isLoading, isPaused, isError, error, failureReason, refetch, isRefetching } =
    useSportProfilesQuery();

  const openWeb = async () => {
    await openInstanceWeb(instanceUrl, sportSettingsWebPath());
  };

  if (isLoading && !data) {
    return (
      <View className="mt-6">
        <Skeleton className="mb-3 h-3 w-28" />
        {Array.from({ length: 3 }, (_, i) => (
          <Skeleton key={i} className="mb-2 h-20 rounded-xl" />
        ))}
      </View>
    );
  }

  if ((isError || isPaused) && !data) {
    return (
      <View className="mt-6">
        <View className="rounded-xl border border-danger/40 bg-tint-error p-3">
          <Text className="text-sm text-danger">
            {friendlyError(error ?? failureReason, t('Could not load sport profiles'))}
          </Text>
          <Pressable
            accessibilityRole="button"
            className="mt-2"
            hitSlop={8}
            onPress={() => void refetch()}
          >
            <Text className="font-semibold text-brand">{t('Retry')}</Text>
          </Pressable>
        </View>
        <Pressable
          accessibilityRole="link"
          className="mt-4 py-1 active:opacity-70"
          hitSlop={8}
          onPress={() => void openWeb()}
        >
          <Text className="text-sm font-semibold text-brand">{t('Open Sport Settings')}</Text>
        </Pressable>
      </View>
    );
  }

  const profiles = data ?? [];

  return (
    <View className="mt-6">
      <Text
        accessibilityRole="header"
        className="mb-1 text-xs font-semibold uppercase tracking-widest text-text-muted"
      >
        {t('Sport profiles')}
      </Text>

      {profiles.length === 0 ? (
        <Text className="mt-4 text-sm text-text-muted">
          {t('No sport profiles yet. Create them in Coach Watts → Sports.')}
        </Text>
      ) : (
        <View className="mt-3 gap-2">
          {profiles.map((profile) => {
            const subtitle = sportTypesSubtitle(profile);
            return (
              <Pressable
                key={profile.id}
                accessibilityRole="button"
                accessibilityLabel={displaySportName(profile)}
                accessibilityValue={{
                  text: [
                    profile.isDefault ? t('Default') : null,
                    subtitle,
                    thresholdSummary(profile, athlete?.distanceUnits),
                  ]
                    .filter(Boolean)
                    .join(', '),
                }}
                className="rounded-xl border border-border bg-card px-4 py-3 active:opacity-80"
                onPress={() => router.push(APP_HREFS.sportProfile(profile.id) as Href)}
              >
                <View className="flex-row items-center gap-2">
                  <View className="min-w-0 flex-1">
                    <View className="flex-row items-center justify-between gap-2">
                      <Text
                        className="flex-1 text-base font-semibold text-text-primary"
                        numberOfLines={2}
                      >
                        {displaySportName(profile)}
                      </Text>
                      {profile.isDefault ? (
                        <Text className="text-[11px] font-semibold uppercase tracking-wide text-brand">
                          {t('Default')}
                        </Text>
                      ) : null}
                    </View>
                    {subtitle ? (
                      <Text className="mt-1 text-xs text-text-muted" numberOfLines={2}>
                        {subtitle}
                      </Text>
                    ) : null}
                    <Text className="mt-1.5 text-sm text-text-body">
                      {thresholdSummary(profile, athlete?.distanceUnits)}
                    </Text>
                  </View>
                  <Chevron />
                </View>
              </Pressable>
            );
          })}
        </View>
      )}

      <Pressable
        accessibilityRole="link"
        className="mt-4 py-1 active:opacity-70"
        hitSlop={8}
        onPress={() => void openWeb()}
        disabled={isRefetching}
      >
        <Text className="text-sm font-semibold text-brand">{t('Open Sport Settings')}</Text>
      </Pressable>
    </View>
  );
}
