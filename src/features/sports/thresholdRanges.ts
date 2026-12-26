import { t } from '@/src/i18n';
import { rangeMessage } from '@/src/lib/bodyRanges';
import { parseDecimal } from '@/src/lib/parseDecimal';

/** What the server takes (`shared/sport-setting-ranges.ts` in the coach repo). */
const THRESHOLDS = {
  ftp: { min: 20, max: 700, name: () => t('FTP'), unit: () => 'W' },
  lthr: { min: 50, max: 230, name: () => t('LTHR'), unit: () => t('bpm') },
  maxHr: { min: 60, max: 250, name: () => t('Max HR'), unit: () => t('bpm') },
} as const;

type ThresholdField = keyof typeof THRESHOLDS;
export type ThresholdTexts = Record<ThresholdField, string>;

/** What is wrong with the changed fields. A stored odd value doesn't stop the others. */
export function thresholdErrors(
  values: ThresholdTexts,
  loaded: ThresholdTexts,
): Partial<Record<ThresholdField, string>> {
  const errors: Partial<Record<ThresholdField, string>> = {};
  const changed = (['ftp', 'lthr', 'maxHr'] as const).filter(
    (field) => values[field].trim() !== loaded[field],
  );
  for (const field of changed) {
    if (!values[field].trim()) continue;
    const { min, max, name, unit } = THRESHOLDS[field];
    const value = Math.round(parseDecimal(values[field]) ?? Number.NaN);
    if (!(value >= min && value <= max)) {
      errors[field] = rangeMessage(name(), { min, max }, unit());
    }
  }

  const lthr = parseDecimal(values.lthr);
  const maxHr = parseDecimal(values.maxHr);
  const heartRate = (['lthr', 'maxHr'] as const).find((field) => changed.includes(field));
  if (heartRate && !errors.lthr && !errors.maxHr && lthr != null && maxHr != null && lthr > maxHr) {
    errors[heartRate] = t("LTHR can't be higher than max HR.");
  }
  return errors;
}
