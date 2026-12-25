import type { DistanceUnits } from '@/src/features/profile/types';
import { humanizeWorkoutType } from '@/src/lib/humanizeWorkoutType';
import { parseDecimal } from '@/src/lib/parseDecimal';
import {
  mpsToPaceLabel,
  parsePaceToMps,
  paceUnitDistanceName,
  paceUnitLabel,
  paceUnitSuffix,
  type PaceUnit,
} from '@/src/lib/pace';

import type { SportProfile, SportThresholdFormValues, SportThresholdPatch } from './types';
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
  return profile.thresholdPace != null;
}

function parseOptionalInt(value: string): number | null | undefined {
  if (!value.trim()) return null;
  const n = parseDecimal(value);
  if (n == null) return undefined;
  return Math.round(n);
}

/** Parse a threshold pace field (mm:ss or decimal minutes) into m/s for the API. */
function parseOptionalPace(value: string, paceUnit: PaceUnit): number | null | undefined {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const mps = parsePaceToMps(trimmed, paceUnit);
  return mps === undefined ? undefined : mps;
}

export function formHasInvalidNumbers(
  values: SportThresholdFormValues,
  includePace: boolean,
  paceUnit: PaceUnit = 'per-km',
): boolean {
  if (values.ftp.trim() && parseOptionalInt(values.ftp) === undefined) return true;
  if (values.lthr.trim() && parseOptionalInt(values.lthr) === undefined) return true;
  if (values.maxHr.trim() && parseOptionalInt(values.maxHr) === undefined) return true;
  if (
    includePace &&
    values.thresholdPace.trim() &&
    parseOptionalPace(values.thresholdPace, paceUnit) === undefined
  ) {
    return true;
  }
  return false;
}

/** The same typed pace in another unit; text that is no pace stays as it is. */
export function convertPaceText(value: string, from: PaceUnit, to: PaceUnit): string {
  const mps = parsePaceToMps(value, from);
  return mps === undefined ? value : mpsToPaceLabel(mps, '', to);
}

/**
 * Send only the fields that the athlete changed: a pace is shown in whole seconds, so sending it
 * back unchanged would move the stored threshold.
 */
export function toSportThresholdPatch(
  values: SportThresholdFormValues,
  includePace: boolean,
  paceUnit: PaceUnit = 'per-km',
): SportThresholdPatch | null {
  const patch: SportThresholdPatch = {};
  const ftp = parseOptionalInt(values.ftp);
  const lthr = parseOptionalInt(values.lthr);
  const maxHr = parseOptionalInt(values.maxHr);
  if (ftp === undefined || lthr === undefined || maxHr === undefined) return null;
  patch.ftp = ftp;
  patch.lthr = lthr;
  patch.maxHr = maxHr;
  if (includePace) {
    const pace = parseOptionalPace(values.thresholdPace, paceUnit);
    if (pace === undefined) return null;
    patch.thresholdPace = pace;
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
