import { useAnnounce } from '@/src/hooks/useAnnounce';
import { Stack } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-screens/experimental';

import { friendlyError } from '@/src/api/errors';
import { COACH_LANGUAGES } from '@/src/features/profile/coachLanguages';
import { useAthleteProfileQuery, usePatchCoachLanguage } from '@/src/features/profile/useProfile';
import { useTabScrollPadding } from '@/src/hooks/useTabScrollPadding';
import { t } from '@/src/i18n';
import { changeLanguagePreference, readLanguagePreference } from '@/src/i18n/device';
import { APP_LOCALES, LOCALE_NAMES, type AppLocale } from '@/src/i18n/locales';
import { hapticError, hapticLight, hapticSuccess } from '@/src/lib/haptics';
import { Colors } from '@/src/theme/colors';
import { useThemeColors } from '@/src/theme/useThemeColors';

const APP_OPTIONS: { value: AppLocale | null; label: string }[] = [
  { value: null, label: t('Same as this phone') },
  ...APP_LOCALES.map((value) => ({ value, label: LOCALE_NAMES[value] })),
];

function LanguageRow({
  label,
  selected,
  disabled,
  isLast,
  onPress,
}: {
  label: string;
  selected: boolean;
  disabled?: boolean;
  isLast: boolean;
  onPress: () => void;
}) {
  const theme = useThemeColors();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ checked: selected, disabled }}
      disabled={disabled}
      className={`flex-row items-center justify-between gap-3 px-4 py-3.5 ${
        isLast ? '' : 'border-b border-border/80'
      } ${disabled ? 'opacity-50' : 'active:opacity-80'}`}
      onPress={onPress}
    >
      <Text className="flex-1 text-base font-medium text-text-primary">{label}</Text>
      <View
        className="h-5 w-5 items-center justify-center rounded-full border"
        style={{
          borderColor: selected ? Colors.brand : theme.textMuted,
          backgroundColor: selected ? Colors.brand : 'transparent',
        }}
      >
        {selected ? <View className="h-2 w-2 rounded-full bg-surface" /> : null}
      </View>
    </Pressable>
  );
}

function CoachLanguagePicker() {
  const { data: profile } = useAthleteProfileQuery();
  const saveLanguage = usePatchCoachLanguage();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useAnnounce(error);

  const current = profile?.language;
  // Older servers don't send it.
  if (current === undefined) return null;
  const currentLabel =
    COACH_LANGUAGES.find((item) => item.value === current)?.label ?? current ?? 'English';

  const onSelect = async (value: string) => {
    hapticLight();
    setError(null);
    try {
      await saveLanguage.mutateAsync(value);
      hapticSuccess();
      setOpen(false);
    } catch (err) {
      hapticError();
      setError(friendlyError(err, t('Failed to save the language')));
    }
  };

  return (
    <View className="mt-8">
      <Text accessibilityRole="header" className="text-lg font-semibold text-text-primary">
        {t('Coach’s language')}
      </Text>
      <Text className="mt-1 text-sm text-text-muted">
        {t(
          'The language of new recommendations, analyses and chat replies. It follows your account on every device.',
        )}
      </Text>
      <View className="mt-3 overflow-hidden rounded-xl border border-border bg-card">
        {open ? (
          COACH_LANGUAGES.map((item, index) => (
            <LanguageRow
              key={item.value}
              label={item.label}
              selected={item.value === (current ?? 'English')}
              disabled={saveLanguage.isPending}
              isLast={index === COACH_LANGUAGES.length - 1}
              onPress={() => void onSelect(item.value)}
            />
          ))
        ) : (
          <Pressable
            testID="coach-language"
            accessibilityRole="button"
            className="flex-row items-center justify-between gap-3 px-4 py-3.5 active:opacity-80"
            onPress={() => {
              hapticLight();
              setOpen(true);
            }}
          >
            <Text className="flex-1 text-base font-medium text-text-primary">{currentLabel}</Text>
            <Text className="text-sm font-medium text-brand">{t('Change…')}</Text>
          </Pressable>
        )}
      </View>
      {error ? (
        <Text accessibilityLiveRegion="polite" className="mt-3 text-sm text-danger">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

export default function LanguageSettingsScreen() {
  const theme = useThemeColors();
  const tabBottomPad = useTabScrollPadding();
  const [preference, setPreference] = useState(readLanguagePreference);

  return (
    <>
      <Stack.Screen options={{ title: t('Language'), headerShown: true }} />
      <SafeAreaView testID="language-screen" style={{ flex: 1, backgroundColor: theme.surface }}>
        <ScrollView
          className="flex-1 bg-surface"
          contentContainerClassName="px-6 pt-4"
          contentContainerStyle={{ paddingBottom: tabBottomPad }}
        >
          <Text accessibilityRole="header" className="text-lg font-semibold text-text-primary">
            {t('App language')}
          </Text>
          <Text className="mt-1 text-sm text-text-muted">
            {t('The language of menus and buttons on this device. The app restarts to change it.')}
          </Text>
          <View className="mt-3 overflow-hidden rounded-xl border border-border bg-card">
            {APP_OPTIONS.map((option, index) => (
              <LanguageRow
                key={option.value ?? 'device'}
                label={option.label}
                selected={preference === option.value}
                isLast={index === APP_OPTIONS.length - 1}
                onPress={() => {
                  if (preference === option.value) return;
                  hapticLight();
                  setPreference(option.value);
                  void changeLanguagePreference(option.value);
                }}
              />
            ))}
          </View>
          <CoachLanguagePicker />
        </ScrollView>
      </SafeAreaView>
    </>
  );
}
