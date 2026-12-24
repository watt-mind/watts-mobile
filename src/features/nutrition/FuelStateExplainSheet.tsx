/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md · designed-as-app */
import { Text, View } from 'react-native';

import { BottomSheet } from '@/src/components/BottomSheet';
import { Button } from '@/src/components/Button';

import { fuelStateExplanation, type FuelStateCode } from './mapNutritionStrategy';
import { t } from '@/src/i18n';

type Props = {
  visible: boolean;
  state: FuelStateCode | null;
  isRest?: boolean;
  carbsTarget?: number | null;
  onClose: () => void;
};

export function FuelStateExplainSheet({ visible, state, isRest, carbsTarget, onClose }: Props) {
  const model = fuelStateExplanation({ state, isRest });

  return (
    <BottomSheet
      visible={visible && model != null}
      onClose={onClose}
      testID="fuel-state-explain-sheet"
    >
      {model ? (
        <>
          <Text accessibilityRole="header" className="text-lg font-semibold text-text-primary">
            {model.title}
          </Text>
          {carbsTarget != null ? (
            <Text className="mt-1 text-sm text-text-muted">
              {t('Today’s carb target · {carbsTarget}g', { carbsTarget: Math.round(carbsTarget) })}
            </Text>
          ) : null}
          <Text className="mt-4 text-base leading-6 text-text-body">{model.meaning}</Text>
          <Text className="mt-4 text-sm font-semibold text-text-primary">{t('Guidance')}</Text>
          <Text className="mt-1 text-sm leading-5 text-text-body">{model.guidance}</Text>
          <Text className="mt-4 text-sm leading-5 text-text-muted">{model.note}</Text>
          <View className="mt-6">
            <Button label={t('Done')} onPress={onClose} testID="fuel-state-explain-done" />
          </View>
        </>
      ) : null}
    </BottomSheet>
  );
}
