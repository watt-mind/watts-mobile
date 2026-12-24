import { Stack } from 'expo-router';

import { useThemeColors } from '@/src/theme/useThemeColors';
import { t } from '@/src/i18n';
import { screenSidesExcept } from '@/src/components/ScreenSides';

/** Keep More root under inbox/settings routes so deep links still get a back target. */
export const unstable_settings = {
  anchor: 'index',
};

const screenLayout = screenSidesExcept('settings');

export default function MoreStackLayout() {
  const theme = useThemeColors();

  return (
    <Stack
      screenLayout={screenLayout}
      screenOptions={{
        headerShown: false,
        headerStyle: { backgroundColor: theme.surface },
        headerTintColor: theme.textPrimary,
        contentStyle: { backgroundColor: theme.surface },
        headerBackButtonDisplayMode: 'minimal',
      }}
    >
      <Stack.Screen name="index" />
      <Stack.Screen
        name="notifications"
        options={{ headerShown: true, title: t('Notifications') }}
      />
      <Stack.Screen name="settings" options={{ headerShown: false }} />
    </Stack>
  );
}
