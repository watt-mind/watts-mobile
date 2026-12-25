/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md · designed-as-app */
import { Stack } from 'expo-router';
import { Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-screens/experimental';

import { friendlyError } from '@/src/api/errors';
import { Button } from '@/src/components/Button';
import { DetailSkeleton } from '@/src/components/Skeleton';
import { NutritionSettingsForm } from '@/src/features/nutrition/NutritionSettingsForm';
import { useNutritionSettingsQuery } from '@/src/features/nutrition/useNutritionSettings';
import { useThemeColors } from '@/src/theme/useThemeColors';
import { t } from '@/src/i18n';

export default function NutritionSettingsScreen() {
  const theme = useThemeColors();
  // Without a connection the query waits for one after the first failure, without an error.
  const { data, isLoading, isPaused, isError, error, failureReason, refetch, isFetching } =
    useNutritionSettingsQuery();

  return (
    <>
      <Stack.Screen
        options={{
          title: t('Nutrition tracking'),
          headerShown: true,
        }}
      />
      <SafeAreaView style={{ flex: 1, backgroundColor: theme.surface }}>
        {isLoading && !data ? (
          <DetailSkeleton />
        ) : (isError || isPaused) && !data ? (
          <View className="content-column flex-1 items-center justify-center bg-surface px-6">
            <Text className="text-center text-base text-text-primary">
              {friendlyError(error ?? failureReason, t('Failed to load nutrition settings'))}
            </Text>
            <Button
              className="mt-4"
              label={isFetching ? t('Retrying…') : t('Retry')}
              loading={isFetching}
              onPress={() => void refetch()}
            />
          </View>
        ) : data ? (
          <NutritionSettingsForm initial={data} />
        ) : null}
      </SafeAreaView>
    </>
  );
}
