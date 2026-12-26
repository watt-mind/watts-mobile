import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';

import { AppIcon } from '@/src/components/AppIcon';
import { weightUnitLabel } from '@/src/features/profile/mapProfile';
import { hapticLight } from '@/src/lib/haptics';
import { useThemeColors } from '@/src/theme/useThemeColors';
import { localizeDecimal, t } from '@/src/i18n';

interface WeightInputProps {
  value: string;
  unitLabel: string;
  isAutoSynced?: boolean;
  onChangeText: (v: string) => void;
}

export function WeightInput({
  value,
  unitLabel,
  isAutoSynced = false,
  onChangeText,
}: WeightInputProps) {
  const theme = useThemeColors();
  const [editing, setEditing] = useState(!isAutoSynced && !value);

  return (
    <View className="mt-4 rounded-xl border border-border bg-card p-4">
      <View className="flex-row items-center justify-between">
        <View>
          <Text className="text-sm font-semibold text-text-primary">{t('Body Weight')}</Text>
          <Text className="mt-0.5 text-xs text-text-muted">
            {t('Weight ({unitLabel}, optional)', { unitLabel })}
          </Text>
        </View>

        {value ? (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: editing }}
            hitSlop={8}
            onPress={() => {
              hapticLight();
              setEditing((prev) => !prev);
            }}
          >
            <Text className="text-xs font-semibold text-brand">
              {editing ? t('Done') : t('Adjust')}
            </Text>
          </Pressable>
        ) : null}
      </View>

      {/* Auto-filled status badge */}
      {value && !editing ? (
        <View className="mt-3 flex-row items-center justify-between rounded-xl bg-surface p-3">
          <View className="flex-row items-center gap-2">
            <AppIcon name="ruler" size={16} tintColor={theme.brandOnSurface} />
            <Text className="text-base font-bold text-text-primary">
              {localizeDecimal(value)}{' '}
              <Text className="text-xs font-normal text-text-muted">{unitLabel}</Text>
            </Text>
          </View>
          {isAutoSynced ? (
            <View className="rounded bg-brand/15 px-2 py-0.5">
              <Text className="text-[11px] font-bold text-brand">{t('Auto-Synced')}</Text>
            </View>
          ) : null}
        </View>
      ) : (
        <TextInput
          accessibilityLabel={t('Weight ({unit})', { unit: unitLabel })}
          className="mt-3 rounded-xl border border-border-control bg-surface px-4 py-3 text-base font-semibold text-text-primary"
          placeholderTextColor={theme.textMuted}
          placeholder={t('e.g. {example}', {
            example: `${unitLabel === weightUnitLabel('Pounds') ? 165 : 75} ${unitLabel}`,
          })}
          value={value}
          onChangeText={onChangeText}
          keyboardType="decimal-pad"
        />
      )}
    </View>
  );
}
