import type { CanonicalUnit, MeasurementMetricOption, MetricCategory } from './types';
import { t } from '@/src/i18n';

/** Same predefined keys as coach-wattz `MeasurementsSettings.vue`. */
export const MEASUREMENT_METRICS: MeasurementMetricOption[] = [
  { key: 'weight', label: t('Weight'), unit: 'kg', category: 'mass' },
  { key: 'height', label: t('Height'), unit: 'cm', category: 'height' },
  { key: 'body_fat_pct', label: t('Body Fat %'), unit: 'pct', category: 'percent' },
  { key: 'neck', label: t('Neck'), unit: 'cm', category: 'length' },
  { key: 'shoulders', label: t('Shoulders'), unit: 'cm', category: 'length' },
  { key: 'waist', label: t('Waist'), unit: 'cm', category: 'length' },
  { key: 'abdomen', label: t('Abdomen'), unit: 'cm', category: 'length' },
  { key: 'hips', label: t('Hips'), unit: 'cm', category: 'length' },
  { key: 'glutes', label: t('Glutes'), unit: 'cm', category: 'length' },
  { key: 'chest', label: t('Chest'), unit: 'cm', category: 'length' },
  { key: 'underbust', label: t('Underbust'), unit: 'cm', category: 'length' },
  { key: 'left_arm', label: t('Left Arm'), unit: 'cm', category: 'length' },
  { key: 'right_arm', label: t('Right Arm'), unit: 'cm', category: 'length' },
  { key: 'left_forearm', label: t('Left Forearm'), unit: 'cm', category: 'length' },
  { key: 'right_forearm', label: t('Right Forearm'), unit: 'cm', category: 'length' },
  { key: 'left_wrist', label: t('Left Wrist'), unit: 'cm', category: 'length' },
  { key: 'right_wrist', label: t('Right Wrist'), unit: 'cm', category: 'length' },
  { key: 'left_thigh', label: t('Left Thigh'), unit: 'cm', category: 'length' },
  { key: 'right_thigh', label: t('Right Thigh'), unit: 'cm', category: 'length' },
  { key: 'left_calf', label: t('Left Calf'), unit: 'cm', category: 'length' },
  { key: 'right_calf', label: t('Right Calf'), unit: 'cm', category: 'length' },
  { key: 'left_ankle', label: t('Left Ankle'), unit: 'cm', category: 'length' },
  { key: 'right_ankle', label: t('Right Ankle'), unit: 'cm', category: 'length' },
  { key: 'inseam', label: t('Inseam'), unit: 'cm', category: 'length' },
  { key: 'muscle_mass_kg', label: t('Muscle Mass'), unit: 'kg', category: 'mass' },
  { key: 'bone_mass_kg', label: t('Bone Mass'), unit: 'kg', category: 'mass' },
  { key: 'custom', label: t('Custom'), unit: 'cm', category: 'length' },
];

export type MeasurementCategoryId = 'all' | 'body' | 'dimensions';

/**
 * Metrics to offer under a category. The selected one stays, or the form below the list
 * would edit a metric that is not shown as selected anywhere.
 */
export function metricsInCategory(
  categoryId: MeasurementCategoryId,
  selectedKey: string,
): MeasurementMetricOption[] {
  if (categoryId === 'all') return MEASUREMENT_METRICS;
  const isBody = categoryId === 'body';
  return MEASUREMENT_METRICS.filter(
    ({ key, category }) =>
      key === 'custom' ||
      key === selectedKey ||
      (category === 'mass' || category === 'percent') === isBody,
  );
}

export const CUSTOM_UNIT_OPTIONS: { value: CanonicalUnit; label: string }[] = [
  { value: 'cm', label: t('Length (cm/in)') },
  { value: 'kg', label: t('Mass (kg/lbs)') },
  { value: 'pct', label: t('Percentage') },
];

export const DEFAULT_METRIC_KEY = 'waist';

export function findMetricOption(metricKey: string): MeasurementMetricOption | undefined {
  if (metricKey.startsWith('custom:')) {
    return { key: 'custom', label: t('Custom'), unit: 'cm', category: 'length' };
  }
  return MEASUREMENT_METRICS.find((m) => m.key === metricKey);
}

export function metricCategoryFor(metricKey: string, canonicalUnit?: string): MetricCategory {
  if (metricKey === 'custom' || metricKey.startsWith('custom:')) {
    if (canonicalUnit === 'kg') return 'mass';
    if (canonicalUnit === 'pct') return 'percent';
    return 'length';
  }
  return findMetricOption(metricKey)?.category ?? 'length';
}

// Greek to the end of Hangul, without the punctuation blocks. Listed as ranges
// because not every Hermes version supports `\p{L}`.
const NON_LATIN = /[\u0370-\u1dff\u1f00-\u1fff\u2c00-\u2dff\u3040-\ud7ff\uf900-\ufaff]/;
const PUNCTUATION =
  /[\u0000-\u002f\u003a-\u0060\u007b-\u00bf\u2000-\u206f\u3000-\u303f\uff00-\uff0f]+/g;

export function slugifyCustomMetric(name: string): string {
  const text = name.trim().normalize('NFC').toLowerCase();
  const slug = text.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  // Latin names keep the key they always had, or their history would split in two.
  if (slug && !NON_LATIN.test(text)) return slug;
  return text.replace(PUNCTUATION, '_').replace(/^_+|_+$/g, '');
}
