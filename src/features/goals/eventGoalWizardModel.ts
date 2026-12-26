import { eventLastDayKey } from '@/src/features/events/mapEvents';
import { convertWeightText, isValidCalendarYmd } from '@/src/features/log/mapLogForm';
import { localDateKey } from '@/src/lib/date';
import {
  displayWeightToKg,
  kgToDisplayWeight,
  weightError,
  weightUnitLabel,
} from '@/src/features/profile/mapProfile';
import type { AthleteProfile } from '@/src/features/profile/types';
import { convertPaceText } from '@/src/features/sports/mapSports';
import {
  MAX_RUN_PACE_MPS,
  mpsToPaceLabel,
  PACE_UNIT_METERS,
  paceRangeMessage,
  paceUnitSuffix,
  parsePaceToMps,
  type PaceUnit,
} from '@/src/lib/pace';
import { parseDecimal } from '@/src/lib/parseDecimal';
import { ymdToWireDate } from '@/src/lib/wireDate';

import type { CreateGoalInput, GoalType } from './types';
import { localizeDecimal, t, tc, tTerm } from '@/src/i18n';

export type GoalPriority = 'LOW' | 'MEDIUM' | 'HIGH';

export type EventGoalWizardForm = {
  type: GoalType;
  title: string;
  /** YYYY-MM-DD deadline */
  targetDate: string;
  priority: GoalPriority;
  description: string;
  metric: string;
  startValue: string;
  targetValue: string;
  /** EVENT: selected calendar event ids (primary = last). */
  eventIds: string[];
  /** EVENT race subtype (web eventSubTypes). Empty until the athlete or an event names one. */
  eventType: string;
};

export const GOAL_TYPE_OPTIONS: {
  id: GoalType;
  label: string;
  description: string;
}[] = [
  {
    id: 'EVENT',
    label: t('Event Preparation'),
    description: t('Prepare for a specific race or event.'),
  },
  {
    id: 'BODY_COMPOSITION',
    label: t('Body Composition'),
    description: t('Lose weight, gain muscle, or maintain.'),
  },
  {
    id: 'PERFORMANCE',
    label: t('Performance'),
    description: t('Improve FTP, VO2 Max, or pace.'),
  },
  {
    id: 'CONSISTENCY',
    label: t('Consistency'),
    description: t('Build habits like weekly hours or frequency.'),
  },
];

export const PERFORMANCE_METRICS = [
  'FTP (Watts)',
  'VO2 Max',
  '5k Pace (min/km)',
  '10k Pace (min/km)',
  'Max Heart Rate',
] as const;

export const CONSISTENCY_METRICS = ['Hours', 'Workouts', 'TSS'] as const;

export const EVENT_SUBTYPES = [
  'Road Race',
  'Criterium',
  'Time Trial',
  'Gran Fondo',
  'MTB (XC)',
  'MTB (Marathon)',
  'Gravel',
  'Cyclocross',
  'Social Ride',
  'Cyclotour',
  'Running (5k)',
  'Running (10k)',
  'Half Marathon',
  'Marathon',
  'Ultra',
  'Triathlon (Sprint)',
  'Triathlon (Olympic)',
  'Triathlon (70.3)',
  'Triathlon (Full)',
] as const;

export const PRIORITY_OPTIONS: { id: GoalPriority; label: string }[] = [
  { id: 'HIGH', label: tc('priority', 'High') },
  { id: 'MEDIUM', label: tc('priority', 'Medium') },
  { id: 'LOW', label: tc('priority', 'Low') },
];

/**
 * Parse an optional start/target value. Comma decimals are accepted (CW-484,
 * CW-557): the wizard's numeric fields use a decimal-pad keyboard, whose only
 * decimal key emits ',' in comma-decimal locales, so `Number("27,5")` was NaN
 * and `validateEventGoalWizardForm` rejected a perfectly valid entry with
 * "Target value must be a number." Returns `undefined` for blank or
 * unparseable text so callers can omit the field rather than wire up a NaN.
 */
function parseOptionalNumber(value: string): number | undefined {
  const n = parseDecimal(value);
  return n == null ? undefined : n;
}

/** The units that the athlete reads and types. Goals are stored in kg and in minutes per km. */
export type GoalUnits = Pick<AthleteProfile, 'weightUnits' | 'distanceUnits'>;
export const STORED_GOAL_UNITS: GoalUnits = {
  weightUnits: 'Kilograms',
  distanceUnits: 'Kilometers',
};

type MeasuredGoal = { type: string; metric?: string | null };

/** Metric names as the web app and the coach write them (`goal-current-value.ts` in the coach repo). */
const WEIGHT_METRIC = /^((body[ _]?)?weight|body[ _]?mass)([ _]?\(?kg\)?)?$/i;

function isWeightGoal({ type, metric }: MeasuredGoal): boolean {
  const name = metric?.trim();
  if (!name || /^kg$/i.test(name)) return type === 'BODY_COMPOSITION';
  return WEIGHT_METRIC.test(name);
}

export function isPaceMetric(metric: string | null | undefined): boolean {
  return metric?.endsWith('(min/km)') ?? false;
}

export function goalPaceUnit(units: GoalUnits): PaceUnit {
  return units.distanceUnits === 'Miles' ? 'per-mile' : 'per-km';
}

/** Pace goals keep their name with "(min/km)", which the web app knows them by. */
export function goalMetricLabel(goal: MeasuredGoal, units: GoalUnits): string | null {
  if (isWeightGoal(goal)) return t('Weight');
  if (!goal.metric) return null;
  return tTerm(
    units.distanceUnits === 'Miles' ? goal.metric.replace('(min/km)', '(min/mi)') : goal.metric,
  );
}

export function formatGoalValue(value: number, goal: MeasuredGoal, units: GoalUnits): string {
  if (isPaceMetric(goal.metric) && value > 0) {
    const unit = goalPaceUnit(units);
    return mpsToPaceLabel(PACE_UNIT_METERS['per-km'] / (value * 60), paceUnitSuffix(unit), unit);
  }
  if (isWeightGoal(goal)) {
    const weight = kgToDisplayWeight(value, units.weightUnits) ?? value;
    return `${localizeDecimal(weight)} ${weightUnitLabel(units.weightUnits)}`;
  }
  return localizeDecimal(value);
}

function parseGoalValue(
  value: string,
  { type, metric }: Pick<EventGoalWizardForm, 'type' | 'metric'>,
  units: GoalUnits,
): number | undefined {
  if (isPaceMetric(metric)) {
    const mps = parsePaceToMps(value, goalPaceUnit(units), MAX_RUN_PACE_MPS);
    return mps && Number((PACE_UNIT_METERS['per-km'] / (mps * 60)).toFixed(4));
  }
  const number = parseOptionalNumber(value);
  return number !== undefined && type === 'BODY_COMPOSITION'
    ? displayWeightToKg(number, units.weightUnits)
    : number;
}

/** The typed values restated, for when the units of the athlete arrive after them. */
export function convertGoalValues(
  form: EventGoalWizardForm,
  from: GoalUnits,
  to: GoalUnits,
): EventGoalWizardForm {
  const convert = (text: string) => {
    if (form.type === 'BODY_COMPOSITION') {
      return convertWeightText(text, from.weightUnits, to.weightUnits);
    }
    return isPaceMetric(form.metric)
      ? convertPaceText(text, goalPaceUnit(from), goalPaceUnit(to))
      : text;
  };
  return {
    ...form,
    startValue: convert(form.startValue),
    targetValue: convert(form.targetValue),
  };
}

export function emptyEventGoalWizardForm(type: GoalType = 'EVENT'): EventGoalWizardForm {
  return {
    type,
    title: '',
    targetDate: '',
    priority: 'MEDIUM',
    description: '',
    metric: type === 'PERFORMANCE' ? PERFORMANCE_METRICS[0] : type === 'CONSISTENCY' ? 'Hours' : '',
    startValue: '',
    targetValue: '',
    eventIds: [],
    eventType: '',
  };
}

/**
 * EventGoalWizard deadline / event date on the wire.
 *
 * CW-493: both used to be UTC-anchored at a fixed hour (`T23:59:59Z` for the
 * deadline, `T00:00:00Z` for the event), and the 23:59:59 variant pushed the
 * day forward for every zone east of UTC — a Kolkata (UTC+5:30) deadline of
 * Aug 10 landed at 05:29 local on Aug 11 and the countdown read one day
 * short. Both are now the canonical UTC-midnight day marker, which
 * `localDateKey` round-trips unchanged in every zone.
 */
export const ymdToGoalDateIso = ymdToWireDate;

export type SelectableEvent = {
  id: string;
  title: string;
  /** First day. */
  dateKey: string | null;
  /** Last day of an event over several days; otherwise the first one. */
  lastDayKey?: string | null;
  description?: string | null;
  subType?: string | null;
  type?: string | null;
  distance?: number | null;
  elevation?: number | null;
  expectedDuration?: number | null;
  terrain?: string | null;
};

/** Upcoming events first (last day ≥ today), then past — for wizard step 2. */
export function sortEventsForGoalWizard(
  events: SelectableEvent[],
  todayKey: string,
): SelectableEvent[] {
  return [...events].sort((a, b) => {
    const aKey = a.dateKey ?? '';
    const bKey = b.dateKey ?? '';
    const aUpcoming = (a.lastDayKey ?? aKey) >= todayKey ? 0 : 1;
    const bUpcoming = (b.lastDayKey ?? bKey) >= todayKey ? 0 : 1;
    if (aUpcoming !== bUpcoming) return aUpcoming - bUpcoming;
    return aKey.localeCompare(bKey);
  });
}

export function mapApiEventForWizard(raw: {
  id: string;
  title?: string | null;
  date?: string | Date | null;
  endDate?: string | Date | null;
  description?: string | null;
  subType?: string | null;
  type?: string | null;
  distance?: number | null;
  elevation?: number | null;
  expectedDuration?: number | null;
  terrain?: string | null;
}): SelectableEvent | null {
  if (!raw.id) return null;
  return {
    id: raw.id,
    title: raw.title?.trim() || t('Untitled event'),
    dateKey: localDateKey(raw.date),
    lastDayKey: eventLastDayKey(raw),
    description: raw.description,
    subType: raw.subType,
    type: raw.type,
    distance: typeof raw.distance === 'number' ? raw.distance : null,
    elevation: typeof raw.elevation === 'number' ? raw.elevation : null,
    expectedDuration: typeof raw.expectedDuration === 'number' ? raw.expectedDuration : null,
    terrain: raw.terrain,
  };
}

const EVENT_FIELDS = ['title', 'targetDate', 'description', 'eventType'] as const;

/** What the form takes from the selected events; without any, its empty values. */
function eventFields(
  events: SelectableEvent[],
  eventIds: string[],
): Pick<EventGoalWizardForm, (typeof EVENT_FIELDS)[number]> {
  const { title, targetDate, description, eventType } = emptyEventGoalWizardForm('EVENT');
  const primary = events.find((event) => event.id === eventIds[eventIds.length - 1]);
  if (!primary) return { title, targetDate, description, eventType };
  return {
    title:
      eventIds.length === 1 ? primary.title : t('{title} and others', { title: primary.title }),
    targetDate: primary.lastDayKey ?? primary.dateKey ?? targetDate,
    description: primary.description?.trim() ? primary.description : description,
    eventType: EVENT_SUBTYPES.find((subType) => subType === primary.subType) ?? eventType,
  };
}

/**
 * Prefill from the selected events (web toggleUserEvent). What came from the ones before goes with
 * them; what the athlete typed stays, unless it describes another primary event.
 */
export function applyPrimaryEventToForm(
  form: EventGoalWizardForm,
  events: SelectableEvent[],
  eventIds: string[],
): EventGoalWizardForm {
  const before = eventFields(events, form.eventIds);
  const after = eventFields(events, eventIds);
  const samePrimary = form.eventIds[form.eventIds.length - 1] === eventIds[eventIds.length - 1];
  const next: EventGoalWizardForm = { ...form, eventIds };
  for (const field of EVENT_FIELDS) {
    const isTyped = form[field] !== before[field];
    const isKept =
      isTyped &&
      (samePrimary || field === 'description' || (field !== 'eventType' && !after[field]));
    if (!isKept) next[field] = after[field];
  }
  return next;
}

export function toggleEventId(eventIds: string[], id: string): string[] {
  if (eventIds.includes(id)) return eventIds.filter((x) => x !== id);
  return [...eventIds, id];
}

export type EventGoalWizardValidateOptions = {
  /**
   * Activation (and similar) may create an EVENT goal with server `eventData`
   * when the athlete has no calendar events yet. Prefer `eventIds` when any
   * are selected.
   */
  allowEventDataStub?: boolean;
  /** YYYY-MM-DD. A new goal can't have been due before. */
  today?: string;
  units?: GoalUnits;
};

export type GoalFormError = {
  /** Missing when the mistake is not in a field of the form. */
  field?: 'title' | 'targetDate' | 'startValue' | 'targetValue';
  message: string;
};

/** What fits in a week, as the server checks it. */
const WEEKLY_LIMITS: Record<string, number> = { Hours: 168, Workouts: 50, TSS: 10_000 };

function goalValueError(
  form: EventGoalWizardForm,
  field: 'startValue' | 'targetValue',
  units: GoalUnits,
): string | null {
  const text = form[field];
  if (!text.trim()) return null;
  const value = parseGoalValue(text, form, units);
  if (isPaceMetric(form.metric)) {
    return value === undefined ? paceRangeMessage(goalPaceUnit(units), MAX_RUN_PACE_MPS) : null;
  }
  if (value === undefined) {
    return field === 'targetValue'
      ? t('Target value must be a number.')
      : t('Start value must be a number.');
  }
  if (form.type === 'BODY_COMPOSITION') return weightError(text, units.weightUnits);
  if (value < 0 || (value === 0 && field === 'targetValue')) return t('Enter a value above zero.');
  const max = form.type === 'CONSISTENCY' ? WEEKLY_LIMITS[form.metric] : undefined;
  return max && value > max ? t('Enter a value of at most {max}.', { max }) : null;
}

export function validateEventGoalWizardForm(
  form: EventGoalWizardForm,
  options: EventGoalWizardValidateOptions = {},
): GoalFormError | null {
  const { today, units = STORED_GOAL_UNITS } = options;
  if (form.title.trim().length < 2) {
    return { field: 'title', message: t('Enter a goal title (at least 2 characters).') };
  }
  if (form.type === 'EVENT' && form.eventIds.length === 0 && !options.allowEventDataStub) {
    return { message: t('Select at least one upcoming event for an event goal.') };
  }
  const targetDate = form.targetDate.trim();
  if (targetDate) {
    if (!isValidCalendarYmd(targetDate)) {
      return { field: 'targetDate', message: t('Enter a valid target date as YYYY-MM-DD.') };
    }
    if (today && targetDate < today) {
      return { field: 'targetDate', message: t('The deadline must not be in the past.') };
    }
  } else if (form.type !== 'EVENT' || form.eventIds.length === 0) {
    return { field: 'targetDate', message: t('Enter a target date for this goal.') };
  }
  if (form.type === 'EVENT') return null;
  if (form.type === 'CONSISTENCY' && !form.targetValue.trim()) {
    return { field: 'targetValue', message: t('Enter a target per week.') };
  }
  for (const field of ['startValue', 'targetValue'] as const) {
    const message = goalValueError(form, field, units);
    if (message) return { field, message };
  }
  return null;
}

function buildAiContext(form: EventGoalWizardForm, primary?: SelectableEvent | null): string {
  const parts = [`Type: ${form.type}.`, `Goal: ${form.title.trim()}.`, 'Phase Preference: BASE.'];
  if (form.type === 'EVENT') {
    const raceType = form.eventType || primary?.subType;
    if (raceType) parts.push(`Race Type: ${raceType}.`);
    if (primary?.distance != null) parts.push(`Distance: ${primary.distance}km.`);
    if (primary?.elevation != null) parts.push(`Elevation: ${primary.elevation}m.`);
    if (primary?.terrain) parts.push(`Terrain: ${primary.terrain}.`);
    if (primary?.expectedDuration != null) {
      parts.push(`Expected Duration: ${primary.expectedDuration}h.`);
    }
  }
  return parts.join(' ');
}

/** Bearer POST body matching web EventGoalWizard saveGoal outcomes. */
export function buildEventGoalWizardInput(
  form: EventGoalWizardForm,
  events: SelectableEvent[] = [],
  units: GoalUnits = STORED_GOAL_UNITS,
): CreateGoalInput {
  const title = form.title.trim();
  const primary =
    form.eventIds.length > 0
      ? events.find((e) => e.id === form.eventIds[form.eventIds.length - 1])
      : null;

  const targetYmd = form.targetDate.trim() || primary?.lastDayKey || primary?.dateKey || '';
  const input: CreateGoalInput = {
    type: form.type,
    title,
    priority: form.priority,
    phase: 'BASE',
    aiContext: buildAiContext(form, primary),
  };

  if (form.description.trim()) {
    input.description = form.description.trim();
  }
  if (targetYmd && isValidCalendarYmd(targetYmd)) {
    input.targetDate = ymdToGoalDateIso(targetYmd);
  }

  if (form.type === 'EVENT') {
    if (form.eventType) input.eventType = form.eventType;
    if (form.eventIds.length > 0) {
      input.eventIds = [...form.eventIds];
      input.eventId = form.eventIds[form.eventIds.length - 1];
      if (form.eventType && form.eventType !== primary?.subType) input.raceTypeChosen = true;
      if (primary?.dateKey) {
        input.eventDate = ymdToGoalDateIso(primary.dateKey);
      }
      if (primary?.distance != null) input.distance = primary.distance;
      if (primary?.elevation != null) input.elevation = primary.elevation;
      if (primary?.expectedDuration != null) input.duration = primary.expectedDuration;
      if (primary?.terrain) input.terrain = primary.terrain;
      return input;
    }

    // Activation / empty-calendar path — server creates a linked event from stub.
    const dateIso = targetYmd
      ? ymdToGoalDateIso(targetYmd)
      : ymdToGoalDateIso(form.targetDate.trim());
    input.eventData = {
      title,
      date: dateIso,
      type: 'RACE',
      subType: form.eventType || undefined,
    };
    input.eventDate = dateIso;
    return input;
  }

  const startValue = parseGoalValue(form.startValue, form, units);
  const targetValue = parseGoalValue(form.targetValue, form, units);

  if (form.type === 'BODY_COMPOSITION') {
    input.metric = 'weight_kg';
    if (startValue !== undefined) input.startValue = startValue;
    if (targetValue !== undefined) input.targetValue = targetValue;
    return input;
  }

  if (form.type === 'PERFORMANCE') {
    if (form.metric.trim()) input.metric = form.metric.trim();
    if (startValue !== undefined) input.startValue = startValue;
    if (targetValue !== undefined) input.targetValue = targetValue;
    return input;
  }

  // CONSISTENCY
  if (form.metric.trim()) input.metric = form.metric.trim();
  if (targetValue !== undefined) input.targetValue = targetValue;
  return input;
}
