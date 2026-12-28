import type { Href } from 'expo-router';

import { parseClockTime } from '@/src/lib/clockTime';
import { localDateYmd, shiftYmd } from '@/src/lib/date';
import { APP_HREFS } from '@/src/linking/appHrefs';

import {
  DESCRIPTION_MAX,
  findOptionForCategoryType,
  JOURNEY_EVENT_OPTIONS,
  optionById,
  severityPresetFromValue,
  severityValueFromPreset,
  type JourneyEventOption,
} from './taxonomy';
import type {
  JourneyEventCategory,
  JourneyEventPayload,
  JourneyEventType,
  RecoveryContextItem,
  RecoveryEventFormValues,
  TimePresetId,
} from './types';
import { dateLocale, t } from '@/src/i18n';

export function toLocalDateTimeValue(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const h = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${d}T${h}:${min}`;
}

const LOCAL_DATETIME_RE = /^(\d{4})-(\d{2})-(\d{2})T(.*)$/;

/**
 * Parses a local datetime: `YYYY-MM-DD`, a `T` and the time as the athlete typed it.
 *
 * Returns `null` on malformed input or a calendar-invalid date (e.g.
 * `2026-02-30T10:00`, `2026-13-01T00:00`) instead of silently falling back to
 * "now" — callers must surface a validation error rather than save a wrong
 * timestamp.
 */
export function fromLocalDateTimeValue(value: string): Date | null {
  const match = LOCAL_DATETIME_RE.exec(value.trim());
  if (!match) return null;
  const [, yStr, mStr, dStr, timeText] = match;
  const time = parseClockTime(timeText!);
  if (!time) return null;
  const [hStr, minStr] = time.split(':');
  const year = Number(yStr);
  const month = Number(mStr);
  const day = Number(dStr);
  const hour = Number(hStr);
  const minute = Number(minStr);
  const date = new Date(year, month - 1, day, hour, minute, 0, 0);
  const isValid =
    date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day &&
    date.getHours() === hour &&
    date.getMinutes() === minute;
  return isValid ? date : null;
}

export function isLocalTimestampValid(value: string): boolean {
  return fromLocalDateTimeValue(value) !== null;
}

/** The two parts of `localTimestamp`, which have a field each. */
export function splitLocalTimestamp(value: string): { date: string; time: string } {
  const [date = '', ...time] = value.split('T');
  return { date, time: time.join('T') };
}

/** What is wrong with the date and time of the form, or null. */
export function eventTimeError(
  values: Pick<RecoveryEventFormValues, 'localTimestamp' | 'original'>,
  now = new Date(),
): string | null {
  const { localTimestamp, original } = values;
  if (original && localTimestamp === original.localTimestamp) return null;
  const at = fromLocalDateTimeValue(localTimestamp);
  if (!at) return t('Enter a time such as 7:30 or 19:30.');
  if (at > now) return t('The event can’t be in the future.');
  return null;
}

function setLocalTime(base: Date, hour: number, minute: number): Date {
  const date = new Date(base);
  date.setHours(hour, minute, 0, 0);
  return date;
}

export function applyTimePreset(preset: TimePresetId, now = new Date()): string {
  if (preset === 'custom') {
    return toLocalDateTimeValue(now);
  }
  if (preset === 'now') {
    return toLocalDateTimeValue(now);
  }
  if (preset === 'earlier-today') {
    const morning = setLocalTime(now, 8, 0);
    if (morning < now) return toLocalDateTimeValue(morning);
    // Before 08:00 that would be in the future.
    const hourAgo = new Date(now.getTime() - 60 * 60 * 1000);
    const midnight = setLocalTime(now, 0, 0);
    return toLocalDateTimeValue(hourAgo > midnight ? hourAgo : midnight);
  }
  // yesterday
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  return toLocalDateTimeValue(setLocalTime(yesterday, 9, 0));
}

export function emptyRecoveryEventForm(now = new Date()): RecoveryEventFormValues {
  return {
    optionId: 'fatigue',
    severityPreset: 'moderate',
    timePreset: 'now',
    localTimestamp: toLocalDateTimeValue(now),
    description: '',
  };
}

/**
 * Resolves the taxonomy option (title, icon, category) for a server-provided
 * recovery context item.
 *
 * `item.label` is free display text chosen by the server, **not** a
 * `JourneyEventOptionId` — looking an option up by label makes `optionById`
 * miss and silently return its first entry (illness / 🌡️) for nearly every
 * item. Always resolve through the structured `category` + `metadata.eventType`
 * pair instead. Returns a stable option even when both are absent.
 */
export function recoveryItemOption(item: RecoveryContextItem): JourneyEventOption {
  const eventType =
    typeof item.metadata?.eventType === 'string' ? item.metadata.eventType : undefined;
  return findOptionForCategoryType(item.category, eventType);
}

/** English texts that servers send in place of a missing description. */
const DEFAULT_DESCRIPTIONS = ['Logged manually', 'Submitted via daily check-in'];

const ORIGIN_LABELS: Record<string, string> = {
  imported_calendar: t('Imported from Intervals calendar'),
  imported_wellness: t('Imported from Intervals wellness'),
  manual: t('Logged manually'),
  daily_checkin: t('Coach check-in'),
};

/** Older servers send only the English text. */
const ORIGIN_KEYS: Record<string, string> = {
  'Imported from Intervals calendar': 'imported_calendar',
  'Imported from Intervals wellness': 'imported_wellness',
  'Logged manually': 'manual',
  'Submitted via daily check-in': 'daily_checkin',
};

function itemOrigin({ origin, originKey }: Record<string, unknown>): string {
  const text = typeof origin === 'string' ? origin : '';
  return ORIGIN_LABELS[String(originKey ?? ORIGIN_KEYS[text])] ?? text;
}

function ownDescription(raw: Record<string, unknown>): string | null {
  if (typeof raw.description !== 'string' || raw.hasDefaultDescription === true) return null;
  return DEFAULT_DESCRIPTIONS.includes(raw.description) ? null : raw.description;
}

/** The answers and the note of a coach check-in; null when the athlete gave neither. */
function checkinDescription(raw: Record<string, unknown>): string | null {
  if (!Array.isArray(raw.rawAnswerSummary)) return ownDescription(raw);
  const answers = raw.rawAnswerSummary
    .filter((question) => question?.answer)
    .map(({ text, answer }) => {
      const label = answer === 'YES' ? t('YES') : answer === 'NO' ? t('NO') : answer;
      return `${text}: ${label}`;
    });
  const notes = typeof raw.userNotes === 'string' ? raw.userNotes.trim() : '';
  return [...answers.slice(0, 2), notes].filter(Boolean).join(' · ') || null;
}

/** The name in the athlete's language, without the severity that the server appends. */
function itemLabel(raw: Record<string, unknown>): string {
  if (raw.kind === 'daily_checkin') return t('Coach check-in');
  const label = typeof raw.label === 'string' ? raw.label : t('Recovery context');
  if (raw.kind !== 'journey_event') return label;
  const eventType = (raw.metadata as { eventType?: unknown } | null | undefined)?.eventType;
  const isKnown = JOURNEY_EVENT_OPTIONS.some((option) => option.category === raw.category);
  return isKnown
    ? findOptionForCategoryType(
        raw.category as string,
        typeof eventType === 'string' ? eventType : undefined,
      ).title
    : label.replace(/ \d+\/10$/, '');
}

export function formFromRecoveryItem(item: RecoveryContextItem): RecoveryEventFormValues {
  const option = recoveryItemOption(item);
  const severityPreset = severityPresetFromValue(item.severity);
  const localTimestamp = toLocalDateTimeValue(new Date(item.startAt));
  const description = ownDescription(item) ?? '';
  const eventType = item.metadata?.eventType;
  return {
    optionId: option.id,
    severityPreset,
    timePreset: 'custom',
    localTimestamp,
    description,
    original: {
      optionId: option.id,
      severityPreset,
      localTimestamp,
      payload: {
        timestamp: item.startAt,
        eventType:
          typeof eventType === 'string' ? (eventType as JourneyEventType) : option.eventType,
        category: (item.category as JourneyEventCategory | null) ?? option.category,
        severity: item.severity ?? severityValueFromPreset(severityPreset),
        description,
      },
    },
  };
}

export function clampDescription(description: string): string {
  return description.trim().slice(0, DESCRIPTION_MAX);
}

export function toJourneyPayload(values: RecoveryEventFormValues): JourneyEventPayload {
  const option = optionById(values.optionId);
  const description = clampDescription(values.description);
  const timestamp = fromLocalDateTimeValue(values.localTimestamp);
  if (!timestamp) {
    throw new Error('Invalid recovery event timestamp');
  }
  const payload: JourneyEventPayload = {
    timestamp: timestamp.toISOString(),
    eventType: option.eventType,
    category: option.category,
    severity: severityValueFromPreset(values.severityPreset),
  };
  const { original } = values;
  if (original) {
    if (values.localTimestamp === original.localTimestamp) {
      payload.timestamp = original.payload.timestamp;
    }
    if (values.optionId === original.optionId) {
      payload.eventType = original.payload.eventType;
      payload.category = original.payload.category;
    }
    if (values.severityPreset === original.severityPreset) {
      payload.severity = original.payload.severity;
    }
  }
  if (description) payload.description = description;
  else if (original?.payload.description) payload.description = null;
  return payload;
}

export function isDescriptionValid(description: string): boolean {
  return description.length <= DESCRIPTION_MAX;
}

/** An event as it was just saved, in the shape of the list from the server. */
function savedJourneyItem(id: string, payload: JourneyEventPayload): RecoveryContextItem {
  const option = findOptionForCategoryType(payload.category, payload.eventType);
  return {
    id: `recovery:journey:${id}`,
    sourceRecordId: id,
    kind: 'journey_event',
    sourceType: 'manual_event',
    label: option.title,
    description: payload.description || null,
    severity: payload.severity,
    startAt: payload.timestamp,
    endAt: payload.timestamp,
    editable: true,
    deletable: true,
    origin: ORIGIN_LABELS.manual!,
    category: payload.category,
    metadata: { eventType: payload.eventType },
  };
}

/** The list after an event was added or changed, newest first like the server's. */
export function withJourneyEvent(
  items: RecoveryContextItem[],
  id: string,
  payload: JourneyEventPayload,
): RecoveryContextItem[] {
  return [savedJourneyItem(id, payload), ...withoutJourneyEvent(items, id)].sort(
    (a, b) => Date.parse(b.startAt) - Date.parse(a.startAt),
  );
}

export function withoutJourneyEvent(
  items: RecoveryContextItem[],
  id: string,
): RecoveryContextItem[] {
  return items.filter((item) => item.kind !== 'journey_event' || item.sourceRecordId !== id);
}

export function parseRecoveryContextItem(raw: unknown): RecoveryContextItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || typeof r.sourceRecordId !== 'string') return null;
  if (typeof r.startAt !== 'string' || typeof r.endAt !== 'string') return null;

  const kind = r.kind;
  if (kind !== 'wellness' && kind !== 'journey_event' && kind !== 'daily_checkin') return null;

  const sourceType = r.sourceType;
  if (
    sourceType !== 'imported' &&
    sourceType !== 'manual_event' &&
    sourceType !== 'daily_checkin'
  ) {
    return null;
  }

  const description = kind === 'daily_checkin' ? checkinDescription(r) : ownDescription(r);
  // Opening the coach check-in creates one. Until something is answered, nothing was submitted.
  if (kind === 'daily_checkin' && !description) return null;

  return {
    id: r.id,
    sourceRecordId: r.sourceRecordId,
    kind,
    sourceType,
    label: itemLabel(r),
    description,
    severity: typeof r.severity === 'number' ? r.severity : null,
    startAt: r.startAt,
    endAt: r.endAt,
    editable: Boolean(r.editable),
    supportsPartialEdit: r.supportsPartialEdit === true,
    deletable: Boolean(r.deletable),
    origin: itemOrigin(r),
    category: typeof r.category === 'string' ? r.category : null,
    metadata:
      r.metadata && typeof r.metadata === 'object'
        ? (r.metadata as Record<string, unknown>)
        : undefined,
  };
}

export function parseRecoveryContextList(raw: unknown): RecoveryContextItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.map(parseRecoveryContextItem).filter((item): item is RecoveryContextItem => !!item);
}

/** Where an item opens. Daily check-ins have their own screen. */
export function recoveryItemHref(item: Pick<RecoveryContextItem, 'kind' | 'sourceRecordId'>): Href {
  if (item.kind === 'daily_checkin') return APP_HREFS.dailyCheckin as Href;
  return APP_HREFS.recoveryEventEdit(item.sourceRecordId) as Href;
}

/**
 * Items active on the athlete's local calendar day.
 *
 * Journey events are point-in-time timestamps (startAt === endAt) — use the
 * device-local calendar day of the timestamp so early/late local hours are not
 * dropped when the UTC date portion differs.
 *
 * Wellness periods and daily check-ins are calendar-day anchors stored as UTC
 * midnights — compare the UTC date portion (same as web activeToday).
 */
export function filterActiveToday(
  items: RecoveryContextItem[],
  today = localDateYmd(),
): RecoveryContextItem[] {
  return items.filter((item) => {
    if (item.kind === 'journey_event') {
      return localDateYmd(new Date(item.startAt)) === today;
    }
    const start = item.startAt.slice(0, 10);
    const end = item.endAt.slice(0, 10);
    return start <= today && end >= today;
  });
}

/** Events for the list that opens them. Coach check-ins only open for the current day. */
export function recoveryHistory(items: RecoveryContextItem[]): RecoveryContextItem[] {
  return items
    .filter((item) => item.kind !== 'daily_checkin')
    .sort((a, b) => Date.parse(b.startAt) - Date.parse(a.startAt));
}

/** The label with the severity, as it reads in lists. */
export function recoveryItemTitle(item: Pick<RecoveryContextItem, 'label' | 'severity'>): string {
  return item.severity != null ? `${item.label} · ${item.severity}/10` : item.label;
}

/** When it was: a day and time for an event, the days for an imported period. */
export function formatRecoveryPeriod(
  item: Pick<RecoveryContextItem, 'kind' | 'startAt' | 'endAt'>,
  today = localDateYmd(),
): string {
  if (item.kind === 'journey_event') return formatRecoveryDate(item.startAt, today);
  const day = (iso: string) =>
    new Date(iso).toLocaleDateString(dateLocale(), {
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    });
  const isOneDay = item.startAt.slice(0, 10) === item.endAt.slice(0, 10);
  return isOneDay ? day(item.startAt) : `${day(item.startAt)} – ${day(item.endAt)}`;
}

export function eventTypeBadgeLabel(eventType: string): string {
  if (eventType === 'RECOVERY_NOTE') return t('Recovery note');
  if (eventType === 'WELLNESS_CHECK') return t('Wellness check');
  return t('Symptom');
}

export function formatRecoveryDate(startAt: string, today = localDateYmd()): string {
  const d = new Date(startAt);
  if (Number.isNaN(d.getTime())) return startAt;
  const eventDate = localDateYmd(d);
  const time = d.toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' });

  if (eventDate === today) {
    return t('Today at {time}', { time });
  }

  if (eventDate === shiftYmd(today, -1)) {
    return t('Yesterday at {time}', { time });
  }

  const day = d.toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric' });
  return `${day} · ${time}`;
}
