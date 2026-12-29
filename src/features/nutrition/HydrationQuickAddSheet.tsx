/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md · designed-as-app */
import { useMemo, useState } from 'react';
import { Modal, Pressable, Text, View } from 'react-native';

import { friendlyError } from '@/src/api/errors';
import { AppIcon } from '@/src/components/AppIcon';
import { SheetBody } from '@/src/components/SheetBody';
import { Spinner } from '@/src/components/Spinner';
import { formatFluid } from '@/src/features/nutrition/mapNutrition';
import { hydrationPresetVolumes } from '@/src/features/nutrition/mapNutritionSettings';
import { DEFAULT_QUICK_ADD_VOLUMES } from '@/src/features/nutrition/nutritionSettingsTypes';
import { useQuickAddHydration } from '@/src/features/nutrition/useNutrition';
import { useNutritionSettingsQuery } from '@/src/features/nutrition/useNutritionSettings';
import { useAthleteDayAtPress } from '@/src/features/profile/useAthleteToday';
import { useAnnounce } from '@/src/hooks/useAnnounce';
import { t } from '@/src/i18n';
import { hapticError, hapticLight, hapticSuccess } from '@/src/lib/haptics';
import { useThemeColors } from '@/src/theme/useThemeColors';

interface HydrationQuickAddSheetProps {
  visible: boolean;
  onClose: () => void;
  currentWaterMl?: number;
  targetWaterMl?: number | null;
}

export function HydrationQuickAddSheet({
  visible,
  onClose,
  currentWaterMl = 0,
  targetWaterMl,
}: HydrationQuickAddSheetProps) {
  const theme = useThemeColors();
  const dayAtPress = useAthleteDayAtPress();
  const hydrationMutation = useQuickAddHydration();
  const { data: settings } = useNutritionSettingsQuery({ enabled: visible });

  const presets = useMemo(() => {
    const volumes = hydrationPresetVolumes(settings?.quickAddVolumes, DEFAULT_QUICK_ADD_VOLUMES);
    return volumes.map((ml) => ({
      ml,
      label: formatFluid(ml),
      sub: t('Add {fluid}', { fluid: formatFluid(ml) }),
    }));
  }, [settings?.quickAddVolumes]);

  const [lastAddedMl, setLastAddedMl] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  useAnnounce(error);

  const handleAdd = async (volumeMl: number) => {
    hapticLight();
    setError(null);
    try {
      await hydrationMutation.mutateAsync({ date: dayAtPress(), volumeMl });
      hapticSuccess();
      setLastAddedMl(volumeMl);
      setTimeout(() => {
        setLastAddedMl(null);
        onClose();
      }, 1200);
    } catch (err) {
      hapticError();
      setError(friendlyError(err, t('Hydration failed')));
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <Pressable accessible={false} className="flex-1 justify-end bg-black/60" onPress={onClose}>
        <Pressable accessible={false} className="rounded-t-3xl bg-surface">
          <SheetBody className="px-6 pb-10 pt-4">
            <View className="mb-4 h-1 w-10 self-center rounded-full bg-border-strong" />

            <View className="mb-2 flex-row items-center justify-between">
              <View className="flex-row items-center gap-2">
                <AppIcon name="drop" size={20} tintColor={theme.hydrationOnSurface} />
                <Text
                  accessibilityRole="header"
                  className="text-lg font-semibold text-text-primary"
                >
                  {t('Add water')}
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                hitSlop={8}
                onPress={onClose}
                className="p-1 active:opacity-70"
              >
                <Text className="text-base font-semibold text-text-muted">{t('Close')}</Text>
              </Pressable>
            </View>

            {targetWaterMl != null ? (
              <Text className="mb-4 text-xs text-text-muted">
                {t('Current: {current} / {goal} goal', {
                  current: formatFluid(currentWaterMl),
                  goal: formatFluid(targetWaterMl),
                })}
              </Text>
            ) : (
              <Text className="mb-4 text-xs text-text-muted">
                {t("Select volume to add to today's hydration total")}
              </Text>
            )}

            <View className="gap-2.5">
              {presets.map((p, index) => (
                <Pressable
                  key={`${p.ml}-${index}`}
                  accessibilityRole="button"
                  accessibilityLabel={t('Add {label}', { label: p.label })}
                  accessibilityValue={{ text: p.sub }}
                  className="flex-row items-center justify-between rounded-xl border border-border bg-card px-4 py-3.5 active:opacity-80"
                  onPress={() => void handleAdd(p.ml)}
                  disabled={hydrationMutation.isPending}
                >
                  <View className="min-w-0 flex-1">
                    <Text className="text-base font-medium text-text-primary">+{p.label}</Text>
                    <Text className="text-xs text-text-muted">{p.sub}</Text>
                  </View>
                  <Text className="text-sm font-semibold text-hydration">{t('Add')}</Text>
                </Pressable>
              ))}
            </View>

            {hydrationMutation.isPending ? <Spinner className="mt-4" /> : null}
            {error ? (
              <Text accessibilityLiveRegion="polite" className="mt-3 text-xs text-danger">
                {error}
              </Text>
            ) : null}
            {lastAddedMl ? (
              <View className="mt-4 rounded-xl border border-success/40 bg-tint-success p-3">
                <Text className="text-center text-xs font-bold text-success">
                  {t("✓ Added {fluid} to today's total", { fluid: formatFluid(lastAddedMl) })}
                </Text>
              </View>
            ) : null}
          </SheetBody>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
