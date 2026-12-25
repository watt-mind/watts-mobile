import type { Href } from 'expo-router';

import { localDateYmd } from '@/src/lib/date';
import { APP_HREFS } from '@/src/linking/appHrefs';

import {
  DESCRIPTION_MAX,
  findOptionForCategoryType,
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

const LOCAL_DATETIME_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

/**
 * Strictly parses a `YYYY-MM-DDTHH:mm` local datetime string.
 *
 * Returns `null` on malformed input or a calendar-invalid date (e.g.
 * `2026-02-30T10:00`, `2026-13-01T00:00`) instead of silently falling back to
 * "now" — callers must surface a validation error rather than save a wrong
 * timestamp.
 */
export function fromLocalDateTimeValue(value: string): Date | null {
  const match = LOCAL_DATETIME_RE.exec(value.trim());
  if (!match) return null;
  const [, yStr, mStr, dStr, hStr, minStr] = match;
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

/** The server sends this text for an event without a description. */
const EMPTY_DESCRIPTION = 'Logged manually';

export function formFromRecoveryItem(item: RecoveryContextItem): RecoveryEventFormValues {
  const option = recoveryItemOption(item);
  const severityPreset = severityPresetFromValue(item.severity);
  const localTimestamp = toLocalDateTimeValue(new Date(item.startAt));
  const description = item.description === EMPTY_DESCRIPTION ? '' : (item.description ?? '');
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
    label: `${option.title} ${payload.severity}/10`,
    description: payload.description || EMPTY_DESCRIPTION,
    severity: payload.severity,
    startAt: payload.timestamp,
    endAt: payload.timestamp,
    editable: true,
    deletable: true,
    origin: EMPTY_DESCRIPTION,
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

  return {
    id: r.id,
    sourceRecordId: r.sourceRecordId,
    kind,
    sourceType,
    label: typeof r.label === 'string' ? r.label : t('Recovery context'),
    description: typeof r.description === 'string' ? r.description : null,
    severity: typeof r.severity === 'number' ? r.severity : null,
    startAt: r.startAt,
    endAt: r.endAt,
    editable: Boolean(r.editable),
    deletable: Boolean(r.deletable),
    origin: typeof r.origin === 'string' ? r.origin : '',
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

  const yesterdayDate = new Date();
  yesterdayDate.setDate(yesterdayDate.getDate() - 1);
  if (eventDate === localDateYmd(yesterdayDate)) {
    return t('Yesterday at {time}', { time });
  }

  return d.toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric' });
}
