import type { ChartTargetRefs } from './structureIntensity';
import type { SportProfile } from '../sports/types';
type Step = Record<string, unknown>;
type Target = {
  value?: number;
  units?: string;
  unit?: string;
  start?: number;
  end?: number;
  range?: { start?: number; end?: number; min?: number; max?: number; units?: string };
  unresolved?: boolean;
  kind?: string;
};

function readTarget(raw: unknown, heart: boolean, type: unknown) {
  if (!raw) return undefined;
  const target: Target =
    typeof raw === 'number'
      ? { value: raw }
      : Array.isArray(raw)
        ? { range: { start: raw[0], end: raw[1] } }
        : (raw as Target);
  const range =
    target.range ?? (target.start != null ? { start: target.start, end: target.end } : undefined);
  const high = Math.max(
    ...[target.value, range?.start, range?.end, range?.min, range?.max].map((n) => Number(n) || 0),
  );
  let units = (target.units || range?.units || target.unit || '').trim();
  if (!units) units = heart ? (high > 100 ? 'bpm' : 'LTHR') : high <= 3 ? '%' : 'w';
  // Older easy steps retained a percentage unit after the value was capped in bpm.
  if (heart) {
    const easy = /warm|cool|rest|recover/i.test(String(type));
    if (
      (isMaxHeartRateUnit(units) && high > 100) ||
      (/^%?\s*lthr$/i.test(units) && high > (easy ? 105 : 130))
    )
      units = 'bpm';
  }
  return { ...target, range, units };
}

export function isMaxHeartRateUnit(unit: string) {
  return /^%?\s*hr$|max/i.test(unit);
}
/**
 * The step with only the target that counts: the one the plan names, else the first of the sport
 * that `isUsable`. Without that check, a target is usable when its threshold is known.
 */
export function primaryStep(
  step: Step,
  refs?: ChartTargetRefs,
  isUsable?: (candidate: Step) => boolean,
): Step {
  const primary = String(step.primaryTarget || '')
    .trim()
    .toLowerCase();
  const preferred = ['hr', 'heart_rate', 'heartrate'].includes(primary) ? 'heartRate' : primary;
  const targets: Record<string, Target | undefined> = {
    power: readTarget(step.power, false, step.type),
    heartRate: readTarget(step.heartRate ?? step.hr, true, step.type),
    pace: step.pace as Target,
  };
  const order = /run|treadmill/i.test(refs?.sport ?? '')
    ? ['pace', 'heartRate', 'power']
    : ['power', 'heartRate', 'pace'];
  const ranked = [preferred, ...order].filter(
    (k) =>
      order.includes(k) && targets[k] && !targets[k]?.unresolved && targets[k]?.kind !== 'freeform',
  );
  const only = (key: string): Step => ({
    ...step,
    power: undefined,
    heartRate: undefined,
    hr: undefined,
    pace: undefined,
    rpe: undefined,
    [key]: targets[key],
  });
  // Keep the relative cue if it is the only one, but prefer a usable alternative.
  const key =
    ranked.find((k) => {
      if (isUsable) return isUsable(only(k));
      const units = targets[k]?.units ?? '';
      if (!refs || /zone/i.test(units)) return true;
      if (k === 'power' && /%|ftp|percent/i.test(units)) return refs.ftp > 0;
      if (k === 'heartRate') {
        if (isMaxHeartRateUnit(units)) return refs.maxHr > 0;
        if (/%|lthr/i.test(units)) return refs.lthr > 0;
      }
      if (k === 'pace' && /%|^(threshold_)?pace$/i.test(units)) return refs.thresholdPace > 0;
      return true;
    }) ?? ranked[0];
  return key ? only(key) : step;
}

export const cycling = (type: string) =>
  !/horse|motor/i.test(type) && /ride|riding|cycl|bik|\bmtb\b|\bspin/i.test(type);
export function ownsFtp(sport: { isDefault?: boolean; types?: string[] }) {
  return !sport.isDefault && !sport.types?.some(cycling);
}
export function workoutFtp(
  type: string | null | undefined,
  sport: SportProfile | null,
  general?: number | null,
) {
  if (!cycling(type || '')) return sport && ownsFtp(sport) ? sport.ftp : null;
  const indoor = sport?.raw.indoorFtp;
  return /indoor|virtual/i.test(type || '') && typeof indoor === 'number' && indoor > 0
    ? indoor
    : (sport?.ftp ?? general);
}

const METERS_PER_UNIT: Record<string, number> = {
  k: 1000,
  km: 1000,
  kms: 1000,
  kilometer: 1000,
  kilometre: 1000,
  mi: 1609.344,
  mile: 1609.344,
  miles: 1609.344,
  m: 1,
  mtr: 1,
  meters: 1,
  metres: 1,
  y: 0.9144,
  yd: 0.9144,
  yds: 0.9144,
  yards: 0.9144,
};

/** Speeds, which go up as the athlete goes faster, in metres per second. */
const MPS_PER_SPEED: [RegExp, number][] = [
  [/^(m\/s|mps|met(re|er)s\/second)$/, 1],
  [/^(m\/min|mpm|met(re|er)s\/minute)$/, 1 / 60],
  [/^((?:km|kilomet(?:er|re)s?)\/(?:hr?|hour)|kmh|kph)$/, 1 / 3.6],
  [/^(mi\/hr?|miles?\/hour|mph)$/, 0.44704],
];

const unitText = (unit: unknown) =>
  String(unit || '')
    .toLowerCase()
    .replace(/\s*\bper\b\s*/, '/')
    .replace(/\s+/g, '');

const speedFactor = (unit: unknown) =>
  MPS_PER_SPEED.find(([pattern]) => pattern.test(unitText(unit)))?.[1];

/** No one is faster, so a pace that would be is written in seconds. */
const FASTEST_MPS = 25;

/**
 * Metres per second of a pace in the unit it declares: a speed such as `m/s`, or a time per
 * distance such as `/km`, `min/mi`, `sec/km` or `/100yd`. Null for any other unit. A time is in
 * minutes unless the unit says seconds, or the value can only be seconds: some plans store 300
 * `/km`.
 */
export function paceToMps(value: unknown, unit: unknown): number | null {
  const pace = Number(typeof value === 'string' ? value.replace(',', '.') : value);
  if (!Number.isFinite(pace) || pace <= 0) return null;
  const factor = speedFactor(unit);
  if (factor) return pace * factor;

  const match = unitText(unit).match(/^(min(?:s|utes?)?|s(?:ecs?|econds?)?)?\/(\d*)([a-z]+)$/);
  const size = METERS_PER_UNIT[match?.[3] || ''];
  // "/m" says nothing: it may stand for a mile, a minute or a metre.
  if (!match || !size || (size <= 1 && !Number(match[2]))) return null;
  const meters = (Number(match[2]) || 1) * size;
  const isSeconds = match[1]?.startsWith('s') || pace > Math.max(10, meters / FASTEST_MPS);
  return meters / (isSeconds ? pace : pace * 60);
}
