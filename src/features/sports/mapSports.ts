import type { DistanceUnits } from '@/src/features/profile/types';
import { humanizeWorkoutType } from '@/src/lib/humanizeWorkoutType';
import { parseDecimal } from '@/src/lib/parseDecimal';
import {
  MAX_PACE_MPS,
  MAX_RUN_PACE_MPS,
  MAX_SWIM_PACE_MPS,
  mpsToPaceLabel,
  paceRangeMessage,
  parsePaceToMps,
  paceUnitDistanceName,
  paceUnitLabel,
  paceUnitSuffix,
  type PaceUnit,
} from '@/src/lib/pace';

import type { SportProfile, SportThresholdFormValues, SportThresholdPatch } from './types';
import { thresholdErrors } from './thresholdRanges';
import { t } from '@/src/i18n';

function asFiniteNumber(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return value;
}

function asNullableString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  return value;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string');
}

export function sportSettingsWebPath(): string {
  return '/profile/settings?tab=sports';
}

export function parseSportProfile(raw: unknown): SportProfile | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  if (typeof row.id !== 'string' || !row.id) return null;

  return {
    id: row.id,
    name: asNullableString(row.name),
    isDefault: Boolean(row.isDefault),
    types: asStringArray(row.types),
    ftp: asFiniteNumber(row.ftp),
    lthr: asFiniteNumber(row.lthr),
    maxHr: asFiniteNumber(row.maxHr),
    thresholdPace: asFiniteNumber(row.thresholdPace),
    raw: { ...row },
  };
}

export function parseSportProfilesFromProfileResponse(json: unknown): SportProfile[] {
  if (!json || typeof json !== 'object') return [];
  const root = json as Record<string, unknown>;
  const profile =
    root.profile && typeof root.profile === 'object'
      ? (root.profile as Record<string, unknown>)
      : root;
  const list = profile.sportSettings;
  if (!Array.isArray(list)) return [];
  return list
    .map(parseSportProfile)
    .filter((item): item is SportProfile => !!item)
    .sort((a, b) => {
      if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
      return (a.name || '').localeCompare(b.name || '');
    });
}

export function displaySportName(profile: SportProfile): string {
  if (profile.name?.trim()) return profile.name.trim();
  if (profile.isDefault) return t('Default');
  if (profile.types.length > 0) {
    return humanizeWorkoutType(profile.types[0]) ?? profile.types[0]!;
  }
  return t('Sport profile');
}

/** Secondary types beyond the primary title, humanized (or null when redundant). */
export function sportTypesSubtitle(profile: SportProfile): string | null {
  if (profile.types.length === 0) return null;
  const primary = displaySportName(profile).toLowerCase();
  const extras = profile.types
    .slice(profile.name?.trim() ? 0 : 1)
    .map((type) => humanizeWorkoutType(type) ?? type)
    .filter((label) => label.toLowerCase() !== primary);
  if (extras.length === 0) return null;
  return t('Also: {extras}', { extras: extras.join(' · ') });
}

/** Families of activity types, as the server groups them (`shared/sport-family.ts`). */
const SPORT_FAMILIES: [RegExp, string][] = [
  [/ride|bik|cycl|mtb|gravel/i, 'Ride'],
  [/run/i, 'Run'],
  [/swim/i, 'Swim'],
  [/walk/i, 'Walk'],
  [/hik/i, 'Hike'],
  [/row/i, 'Rowing'],
];

/** The profile that applies to an activity type, else the default one. */
export function findSportProfile(
  profiles: SportProfile[],
  activityType: string | null | undefined,
): SportProfile | null {
  const type = activityType ?? '';
  const family = SPORT_FAMILIES.find(([pattern]) => pattern.test(type))?.[1];
  const listing = (name: string | undefined) =>
    profiles.filter((profile) => !profile.isDefault && name && profile.types.includes(name));
  const exact = listing(type);
  const matches = exact.length > 0 ? exact : listing(family);
  return (
    matches.find((profile) => profile.ftp != null || profile.lthr != null) ??
    matches[0] ??
    profiles.find((profile) => profile.isDefault) ??
    null
  );
}

/** True when the profile's sport is swum (pace is conventionally per 100 m). */
export function isSwimSportProfile(profile: Pick<SportProfile, 'types' | 'name'>): boolean {
  if (profile.types.some((type) => /swim/i.test(type))) return true;
  return /swim/i.test(profile.name ?? '');
}

/**
 * Resolve the ONE pace unit this profile's threshold is entered and displayed in
 * (CW-483). Swim profiles use per-100m; everything else follows the athlete's
 * `distanceUnits` preference, defaulting to per-km when the profile hasn't loaded.
 */
export function paceUnitForSport(
  profile: Pick<SportProfile, 'types' | 'name'>,
  distanceUnits: DistanceUnits | null | undefined = 'Kilometers',
): PaceUnit {
  if (isSwimSportProfile(profile)) return 'per-100m';
  return distanceUnits === 'Miles' ? 'per-mile' : 'per-km';
}

/** Field label for the threshold pace input, e.g. `Threshold pace (min/100m)`. */
export function thresholdPaceFieldLabel(unit: PaceUnit): string {
  return t('Threshold pace ({unit})', { unit: paceUnitLabel(unit) });
}

/** Helper text naming the single resolved unit, never three at once. */
export function thresholdPaceHelperText(unit: PaceUnit): string {
  return t('Format mm:ss per {distance} (e.g. {example}).', {
    distance: paceUnitDistanceName(unit),
    example: unit === 'per-100m' ? '1:45' : '5:15',
  });
}

export function formFromSportProfile(
  profile: SportProfile,
  paceUnit: PaceUnit = 'per-km',
): SportThresholdFormValues {
  return {
    ftp: profile.ftp != null ? String(profile.ftp) : '',
    lthr: profile.lthr != null ? String(profile.lthr) : '',
    maxHr: profile.maxHr != null ? String(profile.maxHr) : '',
    thresholdPace:
      profile.thresholdPace != null ? mpsToPaceLabel(profile.thresholdPace, '', paceUnit) : '',
  };
}

export function showThresholdPace(profile: SportProfile): boolean {
  return (
    profile.thresholdPace != null ||
    isSwimSportProfile(profile) ||
    [...profile.types, profile.name ?? ''].some((type) => /run|treadmill/i.test(type))
  );
}

/** The same limits as on the server (`shared/threshold-pace-plausibility.ts`). */
function maxThresholdPaceMps({
  types,
  isDefault,
}: Pick<SportProfile, 'types' | 'isDefault'>): number | undefined {
  // A profile that also covers another sport may hold that sport's pace.
  if (types.length > 0 && types.every((type) => /swim/i.test(type))) return MAX_SWIM_PACE_MPS;
  if (isDefault || types.some((type) => /run/i.test(type))) return MAX_RUN_PACE_MPS;
  // Without types, only the unit tells the sport.
  return types.length > 0 ? MAX_PACE_MPS : undefined;
}

/** What is wrong with the changed fields of the form. */
export function sportThresholdErrors(
  profile: SportProfile,
  values: SportThresholdFormValues,
  paceUnit: PaceUnit = 'per-km',
): Partial<Record<keyof SportThresholdFormValues, string>> {
  const loaded = formFromSportProfile(profile, paceUnit);
  const errors: ReturnType<typeof sportThresholdErrors> = thresholdErrors(values, loaded);
  const pace = values.thresholdPace.trim();
  const maxMps = maxThresholdPaceMps(profile);
  if (
    pace &&
    pace !== loaded.thresholdPace &&
    parsePaceToMps(pace, paceUnit, maxMps) === undefined
  ) {
    errors.thresholdPace = paceRangeMessage(paceUnit, maxMps);
  }
  return errors;
}

/** The same typed pace in another unit; text that is no pace stays as it is. */
export function convertPaceText(value: string, from: PaceUnit, to: PaceUnit): string {
  const mps = parsePaceToMps(value, from);
  return mps === undefined ? value : mpsToPaceLabel(mps, '', to);
}

/**
 * Only the fields that the athlete changed, without errors in them: a pace is shown in whole
 * seconds, so sending it back unchanged would move the stored threshold.
 */
export function editedThresholds(
  profile: SportProfile,
  values: SportThresholdFormValues,
  paceUnit: PaceUnit = 'per-km',
): SportThresholdPatch {
  const loaded = formFromSportProfile(profile, paceUnit);
  const patch: SportThresholdPatch = {};
  for (const key of ['ftp', 'lthr', 'maxHr', 'thresholdPace'] as const) {
    const text = values[key].trim();
    if (text === loaded[key]) continue;
    if (!text) patch[key] = null;
    else if (key === 'thresholdPace') {
      patch[key] = parsePaceToMps(text, paceUnit, maxThresholdPaceMps(profile));
    } else patch[key] = Math.round(parseDecimal(text) ?? Number.NaN);
  }
  return patch;
}

/** Build a single-profile upsert row: original API object + lite field overrides. */
export function buildSportSettingsUpsertPayload(
  profile: SportProfile,
  patch: SportThresholdPatch,
): Record<string, unknown>[] {
  // The server refuses `null` for some of the fields it returns as `null` itself.
  const unchanged = Object.fromEntries(
    Object.entries(profile.raw).filter(([, value]) => value !== null),
  );
  return [
    {
      ...unchanged,
      id: profile.id,
      ftp: patch.ftp !== undefined ? patch.ftp : profile.ftp,
      lthr: patch.lthr !== undefined ? patch.lthr : profile.lthr,
      maxHr: patch.maxHr !== undefined ? patch.maxHr : profile.maxHr,
      thresholdPace:
        patch.thresholdPace !== undefined ? patch.thresholdPace : profile.thresholdPace,
    },
  ];
}

export function thresholdSummary(
  profile: SportProfile,
  distanceUnits?: DistanceUnits | null,
): string {
  const parts: string[] = [];
  if (profile.ftp != null) parts.push(t('FTP {ftp}', { ftp: profile.ftp }));
  if (profile.lthr != null) parts.push(t('LTHR {lthr}', { lthr: profile.lthr }));
  if (profile.maxHr != null) parts.push(t('Max HR {maxHr}', { maxHr: profile.maxHr }));
  if (profile.thresholdPace != null) {
    const unit = paceUnitForSport(profile, distanceUnits);
    const value = mpsToPaceLabel(profile.thresholdPace, paceUnitSuffix(unit), unit);
    parts.push(t('Pace {value}', { value }));
  }
  if (parts.length === 0) return t('No thresholds set');
  return parts.join(' · ');
}
