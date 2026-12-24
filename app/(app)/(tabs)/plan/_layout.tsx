import { Stack } from 'expo-router';

import { useThemeColors } from '@/src/theme/useThemeColors';
import { t } from '@/src/i18n';
import { screenSides } from '@/src/components/ScreenSides';

export default function PlanTabLayout() {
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
      <Stack.Screen name="index" options={{ title: t('Plan') }} />
    </Stack>
  );
}
