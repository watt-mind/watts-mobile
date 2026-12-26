import type {
  AthleteMetricsFormValues,
  AthleteMetricsPatch,
  AthleteProfile,
  AiPersona,
  AiSettingsLite,
  DistanceUnits,
  TemperatureUnits,
  WeightUnits,
} from './types';
import { thresholdErrors } from '@/src/features/sports/thresholdRanges';
import { rangeInUnit, rangeMessage, WEIGHT_KG_RANGE } from '@/src/lib/bodyRanges';
import { parseDecimal } from '@/src/lib/parseDecimal';
import { t, tTerm } from '@/src/i18n';

/** Matches coach-wattz `LBS_TO_KG`. */
export const LBS_TO_KG = 0.45359237;

export const AI_PERSONAS: AiPersona[] = [
  'Analytical',
  'Supportive',
  'Drill Sergeant',
  'Motivational',
];

export function profileSettingsWebPath(): string {
  return '/profile/settings';
}

export function athleteProfileWebPath(): string {
  return '/profile/athlete';
}

/** ISO 3166-1 alpha-2 → regional-indicator flag emoji. */
export function countryFlag(country: string | null | undefined): string | null {
  if (!country || typeof country !== 'string') return null;
  const code = country.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) return null;
  return String.fromCodePoint(...[...code].map((c) => 127397 + c.charCodeAt(0)));
}

export function ageFromDob(dob: string | null | undefined): number | null {
  if (!dob || typeof dob !== 'string') return null;
  const birth = new Date(dob.includes('T') ? dob : `${dob}T12:00:00`);
  if (Number.isNaN(birth.getTime())) return null;
  const today = new Date();
  let age = today.getFullYear() - birth.getFullYear();
  const monthDiff = today.getMonth() - birth.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birth.getDate())) {
    age -= 1;
  }
  return age >= 0 && age < 130 ? age : null;
}

export function dangerZoneWebPath(): string {
  return '/settings/danger';
}

export function absoluteInstanceUrl(instanceUrl: string, path: string): string {
  const base = instanceUrl.replace(/\/$/, '');
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${base}${normalized}`;
}

export function normalizeWeightUnits(raw: unknown): WeightUnits {
  return raw === 'Pounds' ? 'Pounds' : 'Kilograms';
}

export function normalizeDistanceUnits(raw: unknown): DistanceUnits {
  return raw === 'Miles' ? 'Miles' : 'Kilometers';
}

export function normalizeTemperatureUnits(raw: unknown): TemperatureUnits {
  return raw === 'Fahrenheit' ? 'Fahrenheit' : 'Celsius';
}

export function normalizeAiPersona(raw: unknown): AiPersona {
  if (typeof raw === 'string' && (AI_PERSONAS as string[]).includes(raw)) {
    return raw as AiPersona;
  }
  return 'Supportive';
}

export function kgToDisplayWeight(weightKg: number | null, units: WeightUnits): number | null {
  if (weightKg == null || !Number.isFinite(weightKg)) return null;
  if (units === 'Pounds') {
    return Number((weightKg / LBS_TO_KG).toFixed(1));
  }
  return Number(weightKg.toFixed(1));
}

/** Convert a display-unit weight back to kg for APIs that store kilograms. */
export function displayWeightToKg(weight: number, units: WeightUnits): number {
  if (units === 'Pounds') {
    return Number((weight * LBS_TO_KG).toFixed(3));
  }
  return weight;
}

export function weightUnitLabel(units: WeightUnits): string {
  return units === 'Pounds' ? t('lbs') : t('kg');
}

export function distanceUnitLabel(units: DistanceUnits): string {
  return units === 'Miles' ? t('mi') : t('km');
}

export function temperatureUnitLabel(units: TemperatureUnits): string {
  return units === 'Fahrenheit' ? '°F' : '°C';
}

/** Display unit for weight fields; falls back to kg when profile is missing. */
export function weightUnit(
  profile: Pick<AthleteProfile, 'weightUnits'> | null | undefined,
): string {
  return weightUnitLabel(profile?.weightUnits ?? 'Kilograms');
}

function asFiniteNumber(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return value;
}

function asNullableString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  return value;
}

export function parseAthleteProfile(json: unknown): AthleteProfile {
  if (!json || typeof json !== 'object') {
    throw new Error('Invalid profile response');
  }
  const root = json as Record<string, unknown>;
  const profile =
    root.profile && typeof root.profile === 'object'
      ? (root.profile as Record<string, unknown>)
      : root;

  return {
    name: asNullableString(profile.name),
    nickname: asNullableString(profile.nickname),
    country: asNullableString(profile.country),
    weightKg: asFiniteNumber(profile.weight),
    weightUnits: normalizeWeightUnits(profile.weightUnits),
    distanceUnits: normalizeDistanceUnits(profile.distanceUnits),
    temperatureUnits: normalizeTemperatureUnits(profile.temperatureUnits),
    timezone: asNullableString(profile.timezone),
    ftp: asFiniteNumber(profile.ftp),
    maxHr: asFiniteNumber(profile.maxHr),
    lthr: asFiniteNumber(profile.lthr),
    restingHr: asFiniteNumber(profile.restingHr),
    // Web treats missing/null as enabled (`!== false`).
    nutritionTrackingEnabled: profile.nutritionTrackingEnabled !== false,
    // PATCH /api/profile leaves some of these out: missing means unknown, not empty.
    ...('email' in profile ? { email: asNullableString(profile.email) } : {}),
    ...('language' in profile ? { language: asNullableString(profile.language) } : {}),
    ...('dob' in profile ? { dob: asNullableString(profile.dob) } : {}),
    ...('aiContext' in profile ? { aiContext: asNullableString(profile.aiContext) } : {}),
  };
}

/** A save response on top of the cached profile, so fields it leaves out keep their value. */
export function mergeSavedProfile(
  cached: AthleteProfile | undefined,
  saved: AthleteProfile,
  sent: Pick<AthleteProfile, 'aiContext'> = {},
): AthleteProfile {
  return {
    ...cached,
    ...(sent.aiContext !== undefined ? { aiContext: sent.aiContext } : {}),
    ...saved,
  };
}

export function parseAiSettingsLite(json: unknown): AiSettingsLite {
  if (!json || typeof json !== 'object') {
    throw new Error('Invalid AI settings response');
  }
  const root = json as Record<string, unknown>;
  return {
    aiPersona: normalizeAiPersona(root.aiPersona),
    aiRequireToolApproval: root.aiRequireToolApproval === true,
    nickname: asNullableString(root.nickname),
    aiContext: asNullableString(root.aiContext),
  };
}

export function aiPersonaOptions(): { value: AiPersona; label: string }[] {
  return AI_PERSONAS.map((value) => ({ value, label: tTerm(value) }));
}

/** Same gate as coach-wattz dashboard / nav. */
export function isNutritionTrackingEnabled(
  profile: Pick<AthleteProfile, 'nutritionTrackingEnabled'> | null | undefined,
): boolean {
  return profile?.nutritionTrackingEnabled !== false;
}

export function emptyAthleteForm(): AthleteMetricsFormValues {
  return {
    weight: '',
    ftp: '',
    maxHr: '',
    lthr: '',
  };
}

export function formFromAthleteProfile(profile: AthleteProfile): AthleteMetricsFormValues {
  const displayWeight = kgToDisplayWeight(profile.weightKg, profile.weightUnits);
  return {
    weight: displayWeight != null ? String(displayWeight) : '',
    ftp: profile.ftp != null ? String(profile.ftp) : '',
    maxHr: profile.maxHr != null ? String(profile.maxHr) : '',
    lthr: profile.lthr != null ? String(profile.lthr) : '',
  };
}

/** Metrics that had a value and were emptied: `editedMetrics` can't tell them from untouched. */
export function clearedMetrics(
  values: AthleteMetricsFormValues,
  loaded: AthleteMetricsFormValues,
): Partial<Record<keyof AthleteMetricsFormValues, null>> {
  const cleared: Partial<Record<keyof AthleteMetricsFormValues, null>> = {};
  for (const key of ['weight', 'ftp', 'maxHr', 'lthr'] as const) {
    if (loaded[key] && !values[key].trim()) cleared[key] = null;
  }
  return cleared;
}

/**
 * Only the metrics that differ from the loaded profile. The server takes every field it gets
 * as a change: it logs the weight for today and settles advice about the thresholds.
 */
export function editedMetrics(
  values: AthleteMetricsFormValues,
  loaded: AthleteMetricsFormValues,
): AthleteMetricsFormValues {
  const edited = emptyAthleteForm();
  for (const key of ['weight', 'ftp', 'maxHr', 'lthr'] as const) {
    if (values[key].trim() !== loaded[key]) edited[key] = values[key];
  }
  return edited;
}

function parseOptionalNumber(value: string): number | undefined {
  return parseDecimal(value) ?? undefined;
}

export function parseOptionalInteger(value: string): number | undefined {
  const n = parseOptionalNumber(value);
  if (n == null) return undefined;
  return Math.round(n);
}

/** What is wrong with the changed metrics. */
export function metricErrors(
  values: AthleteMetricsFormValues,
  loaded: AthleteMetricsFormValues,
  weightUnits: WeightUnits,
): Partial<AthleteMetricsFormValues> {
  const errors: Partial<AthleteMetricsFormValues> = thresholdErrors(values, loaded);
  if (values.weight.trim() && values.weight.trim() !== loaded.weight) {
    const error = weightError(values.weight, weightUnits);
    if (error) errors.weight = error;
  }
  return errors;
}

/** Null when the text is a weight that a person can have. */
export function weightError(text: string, units: WeightUnits): string | null {
  const range = rangeInUnit(WEIGHT_KG_RANGE, units === 'Pounds' ? LBS_TO_KG : 1);
  const weight = parseDecimal(text) ?? Number.NaN;
  return weight >= range.min && weight <= range.max
    ? null
    : rangeMessage(t('Weight'), range, weightUnitLabel(units));
}

/**
 * Build PATCH body using display units for weight (server converts Pounds → kg
 * when `weightUnits` is Pounds).
 */
export function toAthleteMetricsPatch(
  values: AthleteMetricsFormValues,
  weightUnits: WeightUnits,
): AthleteMetricsPatch {
  const patch: AthleteMetricsPatch = {};

  const weight = parseOptionalNumber(values.weight);
  if (weight != null) {
    patch.weight = weight;
    patch.weightUnits = weightUnits;
  }

  const ftp = parseOptionalInteger(values.ftp);
  if (ftp != null) patch.ftp = ftp;

  const maxHr = parseOptionalInteger(values.maxHr);
  if (maxHr != null) patch.maxHr = maxHr;

  const lthr = parseOptionalInteger(values.lthr);
  if (lthr != null) patch.lthr = lthr;

  return patch;
}

export function patchHasFields(patch: AthleteMetricsPatch): boolean {
  return (
    patch.weight !== undefined ||
    patch.ftp !== undefined ||
    patch.maxHr !== undefined ||
    patch.lthr !== undefined
  );
}
