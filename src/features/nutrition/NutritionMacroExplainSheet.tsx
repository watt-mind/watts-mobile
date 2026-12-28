/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md · designed-as-app */
import { Modal, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppIcon, type IconName } from '@/src/components/AppIcon';
import { Button } from '@/src/components/Button';
import { PAGE_SHEET_EDGES } from '@/src/lib/pageSheetEdges';
import type { ThemeColors } from '@/src/theme/colors';
import { NutritionAccentClasses } from '@/src/theme/nutritionAccents';
import { useThemeColors } from '@/src/theme/useThemeColors';

import { buildMacroExplainModel } from './macroExplain';
import { goalProgressPct } from './mapNutrition';
import type { MacroExplainLabel, NutritionDayTotals } from './types';
import { useNutritionSettingsQuery } from './useNutritionSettings';
import { t, tTerm } from '@/src/i18n';

const ACCENT: Record<
  MacroExplainLabel,
  { color: keyof ThemeColors & `macro${string}OnSurface`; barClass: string; icon: IconName }
> = {
  Calories: {
    color: 'macroCaloriesOnSurface',
    barClass: NutritionAccentClasses.calories.bg,
    icon: 'fire',
  },
  Carbs: {
    color: 'macroCarbsOnSurface',
    barClass: NutritionAccentClasses.carbs.bg,
    icon: 'grains',
  },
  Protein: {
    color: 'macroProteinOnSurface',
    barClass: NutritionAccentClasses.protein.bg,
    icon: 'barbell',
  },
  Fat: {
    color: 'macroFatOnSurface',
    barClass: NutritionAccentClasses.fat.bg,
    icon: 'drop-half',
  },
};

export function NutritionMacroExplainSheet({
  visible,
  label,
  day,
  weightKg,
  onClose,
}: {
  visible: boolean;
  label: MacroExplainLabel | null;
  day: NutritionDayTotals | null;
  weightKg?: number | null;
  onClose: () => void;
}) {
  const theme = useThemeColors();
  const { data: settings } = useNutritionSettingsQuery({ enabled: visible && !!label && !!day });

  if (!label || !day) return null;

  const model = buildMacroExplainModel({
    label,
    day,
    weightKg: weightKg ?? settings?.weightKg ?? null,
    settings: settings
      ? {
          bmr: settings.bmr ?? undefined,
          activityLevel: settings.activityLevel,
          baseCaloriesMode: settings.baseCaloriesMode,
          nonExerciseBaseCalories: settings.nonExerciseBaseCalories ?? undefined,
          targetAdjustmentPercent: settings.targetAdjustmentPercent,
          goalProfile: settings.goalProfile,
          fuelingSensitivity: settings.fuelingSensitivity,
          baseProteinPerKg: settings.baseProteinPerKg,
          baseFatPerKg: settings.baseFatPerKg,
        }
      : null,
  });
  const accent = ACCENT[label];
  const progress = goalProgressPct(model.actual, model.target > 0 ? model.target : null);

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <SafeAreaView className="flex-1 bg-surface" edges={PAGE_SHEET_EDGES}>
        <ScrollView className="flex-1" contentContainerClassName="content-column px-6 pb-8 pt-5">
          <View className="flex-row items-center justify-between">
            <View className="min-w-0 flex-1 flex-row items-center gap-2 pr-3">
              <AppIcon name={accent.icon} size={22} tintColor={theme[accent.color]} />
              <Text accessibilityRole="header" className="text-lg font-semibold text-text-primary">
                {t('{label} analysis', { label: tTerm(label) })}
              </Text>
            </View>
            <Text className="text-2xl font-semibold" style={{ color: theme[accent.color] }}>
              {Math.round(model.actual)}
              {model.unit}
            </Text>
          </View>

          <View className="mt-5 rounded-xl border border-border bg-card px-4 py-3.5">
            <View className="flex-row items-center justify-between">
              <Text
                accessibilityRole="header"
                className="text-xs font-semibold uppercase tracking-widest text-text-muted"
              >
                {t('Total daily target')}
              </Text>
              <Text className="text-sm font-semibold text-text-primary">
                {Math.round(model.target)}
                {model.unit}
              </Text>
            </View>
            <View className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-border">
              <View
                className={`h-1.5 rounded-full ${accent.barClass}`}
                style={{ width: `${progress ?? 0}%` }}
              />
            </View>
          </View>

          <View className="mt-6">
            <Text
              accessibilityRole="header"
              className="mb-2 text-xs font-semibold uppercase tracking-widest text-text-muted"
            >
              {t('Calculation logic')}
            </Text>

            {model.rows.length === 0 ? (
              <Text className="py-3 text-sm text-text-muted">
                {t('Target details are not available for this day yet.')}
              </Text>
            ) : (
              model.rows.map((row) => (
                <View
                  key={`${row.label}-${row.value}`}
                  className="flex-row items-start justify-between border-b border-border py-3 last:border-b-0"
                >
                  <View className="min-w-0 flex-1 pr-3">
                    <View className="flex-row flex-wrap items-center gap-1.5">
                      <Text className="text-sm font-medium text-text-primary">{row.label}</Text>
                      {row.badgeLabel ? (
                        <View className="rounded bg-border px-1.5 py-0.5">
                          <Text className="text-[11px] font-semibold uppercase tracking-wide text-text-muted">
                            {row.badgeLabel}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                    <Text className="mt-0.5 text-xs leading-snug text-text-muted">
                      {row.description}
                    </Text>
                  </View>
                  <Text className="text-sm font-semibold text-text-primary">{row.value}</Text>
                </View>
              ))
            )}
          </View>

          <View className="mt-5 rounded-xl border border-border bg-card px-4 py-3.5">
            <Text className="text-sm font-semibold text-text-primary">{t('Coach insight')}</Text>
            <Text className="mt-1.5 text-sm leading-6 text-text-body">{model.coachTip}</Text>
          </View>

          <Button className="mt-6" label={t('Close')} variant="secondary" onPress={onClose} />
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}
