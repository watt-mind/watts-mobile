import type { PhotoNutritionEstimate } from '@/src/features/nutrition/api';
import { localDateYmd } from '@/src/lib/date';
import { parseDecimal } from '@/src/lib/parseDecimal';
import { t } from '@/src/i18n';

export type LogMealSheetMode = 'compose' | 'analyzing' | 'review' | 'logged';

export type EstimateConfidence = NonNullable<PhotoNutritionEstimate['confidence']>;

export function confidenceLabel(confidence: EstimateConfidence | undefined): string | null {
  if (confidence === 'HIGH') return t('High confidence');
  if (confidence === 'MEDIUM') return t('Medium confidence — check portions');
  if (confidence === 'LOW') return t('Rough estimate — check portions');
  return null;
}

export function loggedMealTitle(name: string): string {
  const trimmed = name.trim();
  return trimmed ? t('Logged · {trimmed}', { trimmed }) : t('Logged');
}

export function saveMealDateLabel(selectedDateYmd: string, now = new Date()): string {
  const today = localDateYmd(now);
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (selectedDateYmd === today) return t('Today');
  if (selectedDateYmd === localDateYmd(yesterday)) return t('Yesterday');
  return selectedDateYmd;
}

export function loggedMealContributions(values: {
  calories: string;
  protein: string;
  carbs: string;
  fat: string;
}): { label: string; value: string }[] {
  const format = (value: string, suffix: string): string | null => {
    const parsed = parseDecimal(value);
    if (parsed == null || parsed <= 0) return null;
    return `+${Math.round(parsed * 10) / 10}${suffix}`;
  };

  return [
    { label: t('Energy'), value: format(values.calories, ` ${t('kcal')}`) },
    { label: t('Protein'), value: format(values.protein, 'g') },
    { label: t('Carbs'), value: format(values.carbs, 'g') },
    { label: t('Fat'), value: format(values.fat, 'g') },
  ].filter((item): item is { label: string; value: string } => item.value != null);
}
