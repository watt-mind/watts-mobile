import { LBS_TO_KG } from '@/src/features/profile/mapProfile';
import type { DistanceUnits, WeightUnits } from '@/src/features/profile/types';
import { dateLocale, localizeDecimal, t } from '@/src/i18n';
import { measurementRange, rangeInUnit, rangeMessage } from '@/src/lib/bodyRanges';
import { parseDecimal } from '@/src/lib/parseDecimal';

import { findMetricOption, metricCategoryFor, slugifyCustomMetric } from './catalog';
import type {
  BodyMeasurementEntry,
  BodyMeasurementsSnapshot,
  CanonicalUnit,
  CreateBodyMeasurementPayload,
  MeasurementFormValues,
} from './types';

const CM_PER_INCH = 2.54;

export function emptyMeasurementForm(metricKey = 'waist'): MeasurementFormValues {
  return {
    metricKey,
    customName: '',
    customUnit: 'cm',
    value: '',
    notes: '',
  };
}

/**
 * Parse the measurement value field (CW-555).
 *
 * Every numeric field here is `keyboardType="decimal-pad"`, whose only decimal
 * key emits `,` on a comma-decimal device. Raw `Number('72,5')` was `NaN`, which
 * made `measurementFormHasContent` report "no content" and silently greyed out
 * the Save button with no error. Route through the shared `parseDecimal` so
 * `72,5` and grouped input (`1 234,5`, `1.234,56`) parse, while genuinely
 * invalid text still returns `null`.
 */
function parseMeasurementValue(value: string): number | null {
  return parseDecimal(value.trim());
}

export function measurementFormHasContent(form: MeasurementFormValues): boolean {
  if (!form.value.trim()) return false;
  if (form.metricKey === 'custom' && !form.customName.trim()) return false;
  return parseMeasurementValue(form.value) != null;
}

function asCanonicalUnit(value: unknown): CanonicalUnit {
  if (value === 'kg' || value === 'cm' || value === 'pct') return value;
  return 'cm';
}

export function parseMeasurementEntry(raw: unknown): BodyMeasurementEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || typeof r.metricKey !== 'string') return null;
  if (typeof r.value !== 'number' || !Number.isFinite(r.value)) return null;
  if (r.value < 0 || (r.value === 0 && !/^custom(:|$)/.test(r.metricKey))) return null;
  if (typeof r.recordedAt !== 'string') return null;
  return {
    id: r.id,
    metricKey: r.metricKey,
    displayName: typeof r.displayName === 'string' ? r.displayName : null,
    value: r.value,
    unit: asCanonicalUnit(r.unit),
    recordedAt: r.recordedAt,
    source: typeof r.source === 'string' ? r.source : 'unknown',
    ...(typeof r.sourceRefId === 'string' ? { sourceRefId: r.sourceRefId } : {}),
    sourceRefType: typeof r.sourceRefType === 'string' ? r.sourceRefType : null,
    notes: typeof r.notes === 'string' ? r.notes : null,
  };
}

/** Stands in when the server's latest value of a metric is not a real one. */
function newestOf(items: BodyMeasurementEntry[], metricKey: string): BodyMeasurementEntry | null {
  return items
    .filter((item) => item.metricKey === metricKey)
    .reduce<BodyMeasurementEntry | null>(
      (newest, item) =>
        !newest || Date.parse(item.recordedAt) > Date.parse(newest.recordedAt) ? item : newest,
      null,
    );
}

export function parseBodyMeasurementsResponse(json: unknown): BodyMeasurementsSnapshot {
  if (!json || typeof json !== 'object') {
    return { items: [], latestByMetric: [] };
  }
  const root = json as Record<string, unknown>;
  const items = Array.isArray(root.items)
    ? root.items.map(parseMeasurementEntry).filter((e): e is BodyMeasurementEntry => e != null)
    : [];

  const latestMap =
    root.latestByMetric && typeof root.latestByMetric === 'object'
      ? (root.latestByMetric as Record<string, unknown>)
      : {};
  const latestByMetric = Object.entries(latestMap)
    .map(([metricKey, raw]) => parseMeasurementEntry(raw) ?? newestOf(items, metricKey))
    .filter((e): e is BodyMeasurementEntry => e != null)
    .sort((a, b) => new Date(b.recordedAt).getTime() - new Date(a.recordedAt).getTime());

  return { items, latestByMetric };
}

/** The snapshot after an entry was added, newest first like the server's. */
export function withMeasurement(
  { items, latestByMetric }: BodyMeasurementsSnapshot,
  entry: BodyMeasurementEntry,
): BodyMeasurementsSnapshot {
  const newestFirst = (a: BodyMeasurementEntry, b: BodyMeasurementEntry) =>
    Date.parse(b.recordedAt) - Date.parse(a.recordedAt);
  const sameMetric = latestByMetric.filter((item) => item.metricKey === entry.metricKey);
  const latest = newestOf([entry, ...sameMetric], entry.metricKey) ?? entry;
  return {
    items: [entry, ...items.filter((item) => item.id !== entry.id)].sort(newestFirst),
    latestByMetric: [
      latest,
      ...latestByMetric.filter((item) => item.metricKey !== entry.metricKey),
    ].sort(newestFirst),
  };
}

/** The snapshot after an entry was deleted: the one before it becomes the latest. */
export function withoutMeasurement(
  { items, latestByMetric }: BodyMeasurementsSnapshot,
  id: string,
): BodyMeasurementsSnapshot {
  const rest = items.filter((item) => item.id !== id);
  return {
    items: rest,
    latestByMetric: latestByMetric
      .map((entry) => (entry.id === id ? newestOf(rest, entry.metricKey) : entry))
      .filter((entry): entry is BodyMeasurementEntry => entry != null),
  };
}

export function prefersImperialLength(distanceUnits: DistanceUnits): boolean {
  return distanceUnits === 'Miles';
}

export function prefersImperialMass(weightUnits: WeightUnits): boolean {
  return weightUnits === 'Pounds';
}

export function displayUnitLabel(
  metricKey: string,
  canonicalUnit: CanonicalUnit,
  opts: { weightUnits: WeightUnits; distanceUnits: DistanceUnits },
): string {
  const category = metricCategoryFor(metricKey, canonicalUnit);
  if (category === 'mass') return prefersImperialMass(opts.weightUnits) ? t('lbs') : t('kg');
  if (category === 'percent') return '%';
  if (category === 'height' || category === 'length') {
    return prefersImperialLength(opts.distanceUnits) ? 'in' : 'cm';
  }
  return canonicalUnit;
}

export function toDisplayValue(
  value: number,
  metricKey: string,
  canonicalUnit: CanonicalUnit,
  opts: { weightUnits: WeightUnits; distanceUnits: DistanceUnits },
): number {
  const category = metricCategoryFor(metricKey, canonicalUnit);
  if (category === 'mass' && prefersImperialMass(opts.weightUnits)) {
    return Number((value / LBS_TO_KG).toFixed(1));
  }
  if (
    (category === 'length' || category === 'height') &&
    prefersImperialLength(opts.distanceUnits)
  ) {
    return Number((value / CM_PER_INCH).toFixed(1));
  }
  if (category === 'percent') return Number(value.toFixed(1));
  return Number(value.toFixed(1));
}

/** The value as text for the current language, with its unit apart so that it can look different. */
export function formatMeasurement(
  { value, metricKey, unit }: Pick<BodyMeasurementEntry, 'value' | 'metricKey' | 'unit'>,
  opts: { weightUnits: WeightUnits; distanceUnits: DistanceUnits },
): { value: string; unit: string } {
  return {
    value: localizeDecimal(toDisplayValue(value, metricKey, unit, opts)),
    unit: displayUnitLabel(metricKey, unit, opts),
  };
}

/** The form after a tap on a metric: a draft goes with its metric, the notes with any. */
export function selectMetric(form: MeasurementFormValues, metricKey: string) {
  if (metricKey === form.metricKey) return form;
  return { ...emptyMeasurementForm(metricKey), notes: form.notes };
}

export function fromDisplayValue(
  displayValue: number,
  metricKey: string,
  canonicalUnit: CanonicalUnit,
  opts: { weightUnits: WeightUnits; distanceUnits: DistanceUnits },
): number {
  const category = metricCategoryFor(metricKey, canonicalUnit);
  if (category === 'mass' && prefersImperialMass(opts.weightUnits)) {
    return Number((displayValue * LBS_TO_KG).toFixed(2));
  }
  if (
    (category === 'length' || category === 'height') &&
    prefersImperialLength(opts.distanceUnits)
  ) {
    return Number((displayValue * CM_PER_INCH).toFixed(2));
  }
  return Number(displayValue.toFixed(2));
}

export function formatMetricName(entry: BodyMeasurementEntry): string {
  const known = findMetricOption(entry.metricKey);
  if (known && known.key !== 'custom') return known.label;
  if (entry.displayName?.trim()) return entry.displayName.trim();
  return entry.metricKey.replace(/^custom:/, '').replace(/_/g, ' ');
}

export function formatSource(source: string): string {
  if (source === 'manual_measurement') return t('Manual');
  if (source === 'profile_manual' || source === 'profile') return t('Profile');
  if (source.startsWith('oauth:') || source === 'oauth') return t('Connected');
  if (source.includes('wellness')) return t('Wellness');
  return source.replace(/_/g, ' ');
}

export function formatRecordedAt({
  recordedAt,
  sourceRefType,
}: Pick<BodyMeasurementEntry, 'recordedAt' | 'sourceRefType'>): string {
  const d = new Date(recordedAt);
  if (Number.isNaN(d.getTime())) return recordedAt;
  if (sourceRefType === 'wellness') {
    // A wellness day is stored at midnight UTC: it has no time, and its day is the UTC one.
    return d.toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric', timeZone: 'UTC' });
  }
  return d.toLocaleString(dateLocale(), {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

/** What is allowed for the metric, when the typed value can't be right. */
export function measurementRangeError(
  form: MeasurementFormValues,
  opts: { weightUnits: WeightUnits; distanceUnits: DistanceUnits },
): string | null {
  const metric = findMetricOption(form.metricKey);
  const range = measurementRange(form.metricKey);
  const value = parseMeasurementValue(form.value);
  if (!metric || !range || value == null) return null;
  const isMass = metric.unit === 'kg' && prefersImperialMass(opts.weightUnits);
  const isLength = metric.unit === 'cm' && prefersImperialLength(opts.distanceUnits);
  const limits = rangeInUnit(range, isMass ? LBS_TO_KG : isLength ? CM_PER_INCH : 1);
  if (value >= limits.min && value <= limits.max) return null;
  return rangeMessage(metric.label, limits, displayUnitLabel(metric.key, metric.unit, opts));
}

export function toCreatePayload(
  form: MeasurementFormValues,
  opts: { weightUnits: WeightUnits; distanceUnits: DistanceUnits },
  latest: Pick<BodyMeasurementEntry, 'metricKey' | 'displayName'>[] = [],
): CreateBodyMeasurementPayload | null {
  const display = parseMeasurementValue(form.value);
  if (display == null || display < 0 || (display === 0 && form.metricKey !== 'custom')) return null;

  const isCustom = form.metricKey === 'custom';
  const option = findMetricOption(form.metricKey);
  const unit: CanonicalUnit = isCustom ? form.customUnit : (option?.unit ?? 'cm');
  let metricKey = form.metricKey;
  if (isCustom) {
    const normalize = (name: string) => name.trim().normalize('NFC').toLowerCase();
    const name = normalize(form.customName);
    const slug = slugifyCustomMetric(name);
    const base = slug ? 'custom:' + slug : 'custom';
    const known = latest.find(
      (e) => e.metricKey.startsWith('custom') && normalize(e.displayName || '') === name,
    );
    metricKey = known?.metricKey ?? base;
    for (let n = 2; !known && latest.some((e) => e.metricKey === metricKey && e.displayName); n++)
      metricKey = base + '_' + n;
  }
  return {
    recordedAt: new Date().toISOString(),
    metricKey,
    displayName: isCustom ? form.customName.trim() : null,
    value: fromDisplayValue(display, metricKey, unit, opts),
    unit,
    notes: form.notes.trim() || null,
  };
}

export function measurementsWebPath(): string {
  return '/profile/settings?tab=measurements';
}
