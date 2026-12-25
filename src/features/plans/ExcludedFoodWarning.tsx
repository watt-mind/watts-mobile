/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md · designed-as-app */
import { Text, View } from 'react-native';

import { AppIcon } from '@/src/components/AppIcon';
import { t } from '@/src/i18n';
import { useThemeColors } from '@/src/theme/useThemeColors';

export const EXCLUDED_FOOD_WARNING = t('Names a food you now exclude');

/** For a meal that no longer fits the athlete's dietary settings. */
export function ExcludedFoodWarning() {
  const theme = useThemeColors();
  return (
    <View className="mt-1 flex-row items-center gap-1">
      <AppIcon name="warning" size={14} tintColor={theme.modifyOnSurface} />
      <Text className="flex-1 text-xs font-semibold text-modify">{EXCLUDED_FOOD_WARNING}</Text>
    </View>
  );
}
