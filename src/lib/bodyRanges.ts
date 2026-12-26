import { t } from '@/src/i18n';

type Range = { min: number; max: number };

/** What the server takes (`shared/body-ranges.ts` in the coach repo): kilograms, centimetres, hours. */
export const SLEEP_HOURS_RANGE: Range = { min: 0, max: 24 };
export const WEIGHT_KG_RANGE: Range = { min: 20, max: 350 };

const GIRTH_CM: Range = { min: 5, max: 300 };
const MEASUREMENT_RANGES: Record<string, Range> = {
  weight: WEIGHT_KG_RANGE,
  height: { min: 90, max: 250 },
  // The app reads a saved zero as "not measured".
  body_fat_pct: { min: 1, max: 80 },
  muscle_mass_kg: { min: 5, max: 200 },
  bone_mass_kg: { min: 0.5, max: 20 },
};

/** Null for an athlete's own measurement, which can be anything above zero. */
export function measurementRange(metricKey: string): Range | null {
  if (metricKey === 'custom' || metricKey.startsWith('custom:')) return null;
  return MEASUREMENT_RANGES[metricKey] ?? GIRTH_CM;
}

/** Limits in another unit, rounded inwards so that both can be entered. */
export function rangeInUnit({ min, max }: Range, unitSize: number): Range {
  if (unitSize === 1) return { min, max };
  return {
    min: Math.ceil((min / unitSize) * 10) / 10,
    max: Math.floor((max / unitSize) * 10) / 10,
  };
}

export function rangeMessage(name: string, { min, max }: Range, unit: string): string {
  return t('{name}: enter a value from {min} to {max} {unit}.', {
    name,
    min,
    max,
    unit,
  });
}
