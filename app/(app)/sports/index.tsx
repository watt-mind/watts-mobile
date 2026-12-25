/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md · designed-as-app */
import { Stack } from 'expo-router';
import { ScrollView, Text } from 'react-native';
import { SafeAreaView } from 'react-native-screens/experimental';

import { SportsSection } from '@/src/features/sports/SportsSection';
import { useThemeColors } from '@/src/theme/useThemeColors';
import { t } from '@/src/i18n';

export default function SportsSettingsScreen() {
  const theme = useThemeColors();

  return (
    <>
      <Stack.Screen
        options={{
          title: t('Sports & thresholds'),
          headerShown: true,
        }}
      />
      <SafeAreaView edges={{ bottom: true }} style={{ flex: 1, backgroundColor: theme.surface }}>
        <ScrollView
          className="flex-1 bg-surface"
          contentContainerClassName="content-column px-6 pb-12 pt-4"
        >
          <Text className="text-sm text-text-muted">
            {t('Edit FTP, LTHR, and Max HR for each sport.')}
          </Text>
          <SportsSection />
        </ScrollView>
      </SafeAreaView>
    </>
  );
}
