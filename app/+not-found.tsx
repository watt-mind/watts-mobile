/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md · designed-as-app */
import { Link, Stack } from 'expo-router';
import { Text, View } from 'react-native';
import { t } from '@/src/i18n';

export default function NotFoundScreen() {
  return (
    <>
      <Stack.Screen options={{ title: t('Not found') }} />
      <View className="content-column flex-1 items-center justify-center bg-surface px-6">
        <Text accessibilityRole="header" className="text-xl font-semibold text-text-primary">
          {t('Screen not found')}
        </Text>
        <Link href="/" className="mt-4">
          <Text className="text-brand">{t('Go home')}</Text>
        </Link>
      </View>
    </>
  );
}
