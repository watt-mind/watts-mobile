/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md · designed-as-app */
import { useAnnounce } from '@/src/hooks/useAnnounce';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Spinner } from '@/src/components/Spinner';
import { friendlyError } from '@/src/api/errors';
import { QuotaLimitCard } from '@/src/features/subscriptions/QuotaLimitCard';
import { parseQuotaError, type QuotaInfo } from '@/src/features/subscriptions/quota';
import { BottomSheet } from '@/src/components/BottomSheet';
import { Button } from '@/src/components/Button';
import {
  useLockNutritionPlanMeal,
  useMealRecommendations,
  usePatchNutritionPlanMeal,
} from '@/src/features/nutrition/useNutrition';
import { hapticError, hapticLight, hapticSuccess } from '@/src/lib/haptics';

import { ExcludedFoodWarning } from './ExcludedFoodWarning';
import type { MealRecommendationOption, NutritionPlanWindowView } from './types';
import { t } from '@/src/i18n';

const SLOW_HINT_MS = 8000;

type Props = {
  visible: boolean;
  dateKey: string;
  window: NutritionPlanWindowView | null;
  onClose: () => void;
};

function optionMacros(option: MealRecommendationOption): string {
  const totals = option.totals ?? {};
  const parts: string[] = [];
  if (totals.kcal != null) parts.push(t('{kcal} kcal', { kcal: Math.round(Number(totals.kcal)) }));
  if (totals.carbs != null)
    parts.push(t('{carbs}g C', { carbs: Math.round(Number(totals.carbs)) }));
  if (totals.protein != null)
    parts.push(t('{protein}g P', { protein: Math.round(Number(totals.protein)) }));
  if (totals.fat != null) parts.push(t('{fat}g F', { fat: Math.round(Number(totals.fat)) }));
  return parts.join(' · ');
}

function PickerBody({
  dateKey,
  window,
  onClose,
}: {
  dateKey: string;
  window: NutritionPlanWindowView;
  onClose: () => void;
}) {
  const recommend = useMealRecommendations();
  const lockMeal = useLockNutritionPlanMeal();
  const patchMeal = usePatchNutritionPlanMeal();

  const [options, setOptions] = useState<MealRecommendationOption[]>([]);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  useAnnounce(error);
  const [quota, setQuota] = useState<QuotaInfo | null>(null);
  const [slowHint, setSlowHint] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const slowTimer = setTimeout(() => {
      if (!cancelled) setSlowHint(true);
    }, SLOW_HINT_MS);

    void recommend
      .mutateAsync({
        date: dateKey,
        windowType: window.windowKey || window.windowType,
        targetCarbs: window.targetCarbs || undefined,
        targetProtein: window.targetProtein || undefined,
        targetKcal: window.targetKcal || undefined,
      })
      .then((rows) => {
        if (cancelled) return;
        setOptions(rows);
        setSlowHint(false);
      })
      .catch((err) => {
        if (cancelled) return;
        hapticError();
        const limit = parseQuotaError(err, 'MEAL_RECOMMENDATION');
        if (limit) {
          setQuota(limit);
        } else {
          setError(friendlyError(err, t('Could not load meal options')));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
        clearTimeout(slowTimer);
      });

    return () => {
      cancelled = true;
      clearTimeout(slowTimer);
    };
    // Mounted per window key — fetch once on open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const busy = loading || confirming;

  const onConfirm = async () => {
    if (selectedIndex == null || !options[selectedIndex]) return;
    const meal = options[selectedIndex];
    setConfirming(true);
    setError(null);
    try {
      if (window.meal?.id) {
        await patchMeal.mutateAsync({
          mealId: window.meal.id,
          action: 'replace',
          meal,
        });
      } else {
        await lockMeal.mutateAsync({
          date: dateKey,
          windowType: window.windowType,
          windowKey: window.windowKey,
          slotName: window.slotName ?? undefined,
          meal,
        });
      }
      hapticSuccess();
      onClose();
    } catch (err) {
      hapticError();
      setError(friendlyError(err, t('Could not lock this meal')));
    } finally {
      setConfirming(false);
    }
  };

  return (
    <>
      <Text accessibilityRole="header" className="mb-1 text-lg font-semibold text-text-primary">
        {t('Choose a meal')}
      </Text>
      <Text className="mb-3 text-sm text-text-muted">
        {window.label}
        {window.targetKcal ? ` · ${t('~{kcal} kcal', { kcal: window.targetKcal })}` : ''}
      </Text>

      {loading ? (
        <View className="items-center gap-2 py-8" testID="plan-nutrition-meal-picker-pending">
          <Spinner />
          <Text className="text-sm text-text-muted">{t('Finding meal options…')}</Text>
          {slowHint ? (
            <Text className="px-2 text-center text-xs text-text-muted">
              {t('Still working — meal recommendations can take a minute.')}
            </Text>
          ) : null}
        </View>
      ) : null}

      {quota ? (
        <QuotaLimitCard
          className="mb-3"
          compact
          info={quota}
          surface="nutrition_meal_recommendation"
        />
      ) : null}

      {error ? (
        <View className="mb-3 rounded-xl border border-danger/40 bg-tint-error p-3">
          <Text
            accessibilityLiveRegion="polite"
            className="text-sm text-danger"
            testID="plan-nutrition-meal-picker-error"
          >
            {error}
          </Text>
        </View>
      ) : null}

      {!loading && !error && !quota && options.length === 0 ? (
        <Text className="py-4 text-sm text-text-muted">
          {t('No meal options for this window.')}
        </Text>
      ) : null}

      <View className="gap-2">
        {options.map((option, index) => {
          const selected = selectedIndex === index;
          const macros = optionMacros(option);
          return (
            <Pressable
              key={`${option.title}-${index}`}
              testID={`plan-nutrition-meal-option-${index}`}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected, disabled: busy }}
              disabled={busy}
              className={`rounded-xl border px-3 py-3 ${
                selected ? 'border-brand bg-brand/10' : 'border-border bg-card'
              }`}
              onPress={() => {
                hapticLight();
                setSelectedIndex(index);
              }}
            >
              <Text className="text-sm font-semibold text-text-primary">{option.title}</Text>
              {macros ? <Text className="mt-1 text-xs text-text-muted">{macros}</Text> : null}
              {option.namesExcludedFood ? <ExcludedFoodWarning /> : null}
            </Pressable>
          );
        })}
      </View>

      {!loading ? (
        <View className="mt-3">
          <Button
            label={t('✨ Suggest AI meal')}
            variant="secondary"
            disabled={busy}
            onPress={() => {
              hapticLight();
              setLoading(true);
              setError(null);
              setQuota(null);
              setSelectedIndex(null);
              void recommend
                .mutateAsync({
                  date: dateKey,
                  windowType: window.windowKey || window.windowType,
                  targetCarbs: window.targetCarbs || undefined,
                  targetProtein: window.targetProtein || undefined,
                  targetKcal: window.targetKcal || undefined,
                  forceLlm: true,
                })
                .then((rows) => {
                  setOptions(rows);
                  setSlowHint(false);
                })
                .catch((err) => {
                  hapticError();
                  const limit = parseQuotaError(err, 'MEAL_RECOMMENDATION');
                  if (limit) {
                    setQuota(limit);
                  } else {
                    setError(friendlyError(err, t('Could not generate AI meal suggestion')));
                  }
                })
                .finally(() => {
                  setLoading(false);
                });
            }}
          />
        </View>
      ) : null}

      <Button
        className="mt-4"
        label={window.meal ? t('Replace meal') : t('Lock meal')}
        testID="plan-nutrition-meal-lock"
        loading={confirming}
        disabled={busy || selectedIndex == null}
        onPress={() => void onConfirm()}
      />
      <View className="mt-2">
        <Button label={t('Cancel')} variant="secondary" disabled={confirming} onPress={onClose} />
      </View>
    </>
  );
}

export function MealRecommendationPickerSheet({ visible, dateKey, window, onClose }: Props) {
  return (
    <BottomSheet
      visible={visible && window != null}
      onClose={onClose}
      testID="plan-nutrition-meal-picker"
    >
      {window ? (
        <PickerBody
          key={`${dateKey}:${window.key}`}
          dateKey={dateKey}
          window={window}
          onClose={onClose}
        />
      ) : null}
    </BottomSheet>
  );
}
