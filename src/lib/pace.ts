/**
 * Shared pace conversion helpers.
 *
 * The API stores pace thresholds/targets in m/s. Humans think in mm:ss per
 * distance unit (km, mile, or 100m depending on sport). These helpers convert
 * between the two so every screen that shows or edits a pace value uses the
 * same math.
 *
 * The unit is always EXPLICIT (CW-483): a value can only be rendered or parsed
 * against a known reference distance, otherwise a swimmer's `1:45 /100m` and a
 * runner's `1:45 /km` collapse into the same (wrong) m/s.
 */

import { t } from '@/src/i18n';

/** Reference distance a mm:ss pace is measured over. */
export type PaceUnit = 'per-km' | 'per-mile' | 'per-100m';

/** Metres covered by one unit of pace. */
export const PACE_UNIT_METERS: Record<PaceUnit, number> = {
  'per-km': 1000,
  'per-mile': 1609.344,
  'per-100m': 100,
};

/** Suffix appended to a rendered pace, e.g. `5:15/km`. */
export function paceUnitSuffix(unit: PaceUnit): string {
  switch (unit) {
    case 'per-mile':
      return '/mi';
    case 'per-100m':
      return '/100m';
    default:
      return '/km';
  }
}

/** Field label / helper wording for a single resolved unit, e.g. `min/100m`. */
export function paceUnitLabel(unit: PaceUnit): string {
  switch (unit) {
    case 'per-mile':
      return 'min/mi';
    case 'per-100m':
      return 'min/100m';
    default:
      return 'min/km';
  }
}

/** Human name of the reference distance, e.g. `mile`. */
export function paceUnitDistanceName(unit: PaceUnit): string {
  switch (unit) {
    case 'per-mile':
      return t('mile');
    case 'per-100m':
      return '100 m';
    default:
      return t('km');
  }
}

/**
 * Format an m/s value as an `M:SS` label for the given unit. Optional suffix,
 * e.g. `/km`. Defaults to minutes-per-km so existing per-km call sites keep
 * their behaviour.
 */
export function mpsToPaceLabel(mps: number, suffix = '', unit: PaceUnit = 'per-km'): string {
  const minutesPerUnit = PACE_UNIT_METERS[unit] / (mps * 60);
  if (!Number.isFinite(minutesPerUnit) || minutesPerUnit <= 0) return `${mps.toFixed(2)} m/s`;
  const mins = Math.floor(minutesPerUnit);
  const secs = Math.round((minutesPerUnit - mins) * 60);
  const safeSecs = secs === 60 ? 0 : secs;
  const safeMins = secs === 60 ? mins + 1 : mins;
  return `${safeMins}:${String(safeSecs).padStart(2, '0')}${suffix}`;
}

/** The paces that the server takes for a threshold, in m/s. Faster or slower ones are slips. */
const MIN_PACE_MPS = 0.3;
export const MAX_SWIM_PACE_MPS = 3;
export const MAX_RUN_PACE_MPS = 7;
/** Rowing or cycling can be much faster than running. */
export const MAX_PACE_MPS = 15;

/** For a pace of which only the unit is known. */
function fastestPace(unit: PaceUnit): number {
  return unit === 'per-100m' ? MAX_SWIM_PACE_MPS : MAX_PACE_MPS;
}

/**
 * Parse a pace string back to m/s for the given unit. Accepts `mm:ss` (e.g.
 * "5:15"), the same without the colon ("515") or whole minutes (e.g. "5"). "4.30" is refused:
 * it can mean 4:30 as well as 4:18. Returns undefined when the input isn't a possible pace.
 */
export function parsePaceToMps(
  value: string,
  unit: PaceUnit = 'per-km',
  maxMps = fastestPace(unit),
): number | undefined {
  const match = value
    .normalize('NFKC')
    .trim()
    .match(/^(\d{1,3}):([0-5]?\d)$|^(\d{1,2})([0-5]\d)?$/);
  if (!match) return undefined;
  const seconds = Number(match[1] ?? match[3]) * 60 + Number(match[2] ?? match[4] ?? 0);
  const mps = PACE_UNIT_METERS[unit] / seconds;
  return mps >= MIN_PACE_MPS && mps <= maxMps ? mps : undefined;
}

/** Says which paces `parsePaceToMps` takes. */
export function paceRangeMessage(unit: PaceUnit, maxMps = fastestPace(unit)): string {
  const label = (seconds: number) =>
    `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  return t('Enter a pace as mm:ss per {distance}, from {fastest} to {slowest}.', {
    distance: paceUnitDistanceName(unit),
    fastest: label(Math.ceil(PACE_UNIT_METERS[unit] / maxMps)),
    slowest: label(Math.floor(PACE_UNIT_METERS[unit] / MIN_PACE_MPS)),
  });
}
