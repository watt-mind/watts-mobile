import { Stack } from 'expo-router';

import { useThemeColors } from '@/src/theme/useThemeColors';
import { t } from '@/src/i18n';
import { screenSides } from '@/src/components/ScreenSides';

/** Keep Settings root under child routes so deep links still get a back target. */
export const unstable_settings = {
  anchor: 'index',
};

export default function SettingsStackLayout() {
  const theme = useThemeColors();

  return (
    <Stack
      screenLayout={screenSides}
      screenOptions={{
        headerShown: true,
        headerStyle: { backgroundColor: theme.surface },
        headerTintColor: theme.textPrimary,
        contentStyle: { backgroundColor: theme.surface },
        headerBackButtonDisplayMode: 'minimal',
      }}
    >
      <Stack.Screen name="index" options={{ title: t('Settings') }} />
      <Stack.Screen name="notifications" options={{ title: t('Notification settings') }} />
      <Stack.Screen name="subscription" options={{ title: t('Subscription') }} />
      <Stack.Screen name="language" options={{ title: t('Language') }} />
      <Stack.Screen name="units" options={{ title: t('Units & locale') }} />
      <Stack.Screen name="appearance" options={{ title: t('Appearance') }} />
      <Stack.Screen name="log" options={{ title: t('Default log view') }} />
      <Stack.Screen name="coach" options={{ title: t('Coach persona') }} />
      {/* nutrition stays file-routed when present */}
      <Stack.Screen name="nutrition" options={{ title: t('Nutrition tracking') }} />
    </Stack>
  );
}
