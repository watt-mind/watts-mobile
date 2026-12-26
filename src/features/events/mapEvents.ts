import { localDateFromYmd, localDateKey } from '@/src/lib/date';

import { parseClockTime } from '@/src/lib/clockTime';

import type {
  CalendarEventGlance,
  EventApi,
  EventDetail,
  EventGoalApi,
  EventGoalGlance,
} from './types';
import { dateLocale, t, tn, tTerm } from '@/src/i18n';

function startOfLocalDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/** Whole local calendar days from today to event date (can be negative if past). */
export function daysUntilLocal(
  eventDate: string | Date | null | undefined,
  now = new Date(),
): number | null {
  const key = localDateKey(eventDate);
  if (!key) return null;
  const eventDay = localDateFromYmd(key);
  const today = startOfLocalDay(now);
  const ms = eventDay.getTime() - today.getTime();
  return Math.round(ms / (24 * 60 * 60 * 1000));
}

/** Local key of the last day: the first one, unless the event takes several days. */
export function eventLastDayKey(event: Pick<EventApi, 'date' | 'endDate'>): string | null {
  const first = localDateKey(event.date);
  const last = localDateKey(event.endDate);
  return first && last && last > first ? last : first;
}

/** Days until the event starts: 0 while it runs, negative once its last day is over. */
function daysUntilEvent(raw: EventApi, now: Date): number | null {
  const untilStart = daysUntilLocal(raw.date, now);
  const untilEnd = daysUntilLocal(eventLastDayKey(raw), now);
  if (untilStart == null || untilEnd == null || untilStart >= 0) return untilStart;
  return untilEnd >= 0 ? 0 : untilEnd;
}

export function countdownLabel(daysUntil: number): string {
  if (daysUntil === 0) return t('Today');
  if (daysUntil === 1) return t('1 day');
  return tn(daysUntil, '{count} day', '{count} days');
}

/** Prefer city, country; fall back to freeform location (web calendar parity). */
export function formatEventLocation(
  raw: Pick<EventApi, 'city' | 'country' | 'location'>,
): string | null {
  const cityCountry = [raw.city?.trim(), raw.country?.trim()].filter(Boolean).join(', ');
  if (cityCountry) return cityCountry;
  const location = raw.location?.trim();
  return location || null;
}

/** The subtype or type of an event; the app itself saves races as `RACE`. */
export function eventTypeLabel(raw: Pick<EventApi, 'type' | 'subType'>): string | null {
  const type = raw.subType?.trim() || raw.type?.trim();
  return type ? eventTypeTerm(type) : null;
}

function eventTypeTerm(type: string): string {
  return type === 'RACE' ? t('Race') : tTerm(type);
}

/** A start time as the reader writes it; an old one that was typed freely shows as it is. */
export function formatClockTime(text: string): string {
  const time = parseClockTime(text);
  if (!time) return text;
  const [hour, minute] = time.split(':').map(Number);
  return new Date(2000, 0, 1, hour, minute).toLocaleTimeString(dateLocale(), {
    hour: 'numeric',
    minute: '2-digit',
  });
}

/** Web AthleteProfileCard `formatEventMeta`: type · location. */
export function formatEventMeta(raw: EventApi): string {
  const type = eventTypeLabel(raw) ?? t('Event');
  const location = formatEventLocation(raw);
  if (location) return `${type} · ${location}`;
  return type;
}

function monthDayLabels(eventDate: string | Date | null | undefined): {
  monthLabel: string | null;
  dayLabel: string | null;
} {
  const key = localDateKey(eventDate);
  if (!key) return { monthLabel: null, dayLabel: null };
  const date = localDateFromYmd(key);
  return {
    monthLabel: date.toLocaleString(dateLocale(), { month: 'short' }),
    dayLabel: String(date.getDate()),
  };
}

function formatEventDateLabel(eventDate: string | Date | null | undefined): string | null {
  const key = localDateKey(eventDate);
  if (!key) return null;
  const date = localDateFromYmd(key);
  return date.toLocaleDateString(dateLocale(), {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

function mapGoalGlance(raw: EventGoalApi): EventGoalGlance | null {
  const title = raw.title?.trim();
  if (!title || !raw.id) return null;
  const targetKey = localDateKey(raw.targetDate);
  let targetDateLabel: string | null = null;
  if (targetKey) {
    targetDateLabel = localDateFromYmd(targetKey).toLocaleDateString(dateLocale(), {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  }
  return {
    id: raw.id,
    title,
    status: raw.status?.trim() || null,
    targetDateLabel,
  };
}

export function mapEventGlance(raw: EventApi, now = new Date()): CalendarEventGlance | null {
  const days = daysUntilEvent(raw, now);
  if (days == null || days < 0) return null;
  const title = raw.title?.trim();
  if (!title) return null;
  const { monthLabel, dayLabel } = monthDayLabels(raw.date);
  return {
    id: raw.id,
    title,
    date: raw.date ? String(raw.date) : null,
    type: raw.type ?? null,
    subType: raw.subType ?? null,
    meta: formatEventMeta(raw),
    monthLabel,
    dayLabel,
    priority: raw.priority?.trim() || null,
    daysUntil: days,
    countdownLabel: countdownLabel(days),
  };
}

/** Upcoming events sorted soonest-first; past excluded. */
export function mapUpcomingEvents(
  raw: EventApi[] | undefined,
  now = new Date(),
): CalendarEventGlance[] {
  const glances = (raw ?? [])
    .map((e) => mapEventGlance(e, now))
    .filter((e): e is CalendarEventGlance => e != null);
  glances.sort((a, b) => a.daysUntil - b.daysUntil || a.title.localeCompare(b.title));
  return glances;
}

export function pickNextEvent(
  events: CalendarEventGlance[] | undefined,
): CalendarEventGlance | null {
  return events?.[0] ?? null;
}

export function mapEventDetail(raw: EventApi, now = new Date()): EventDetail | null {
  const title = raw.title?.trim();
  if (!title || !raw.id) return null;

  const days = daysUntilEvent(raw, now);
  const lastDayKey = eventLastDayKey(raw);
  const type = raw.type?.trim() || null;
  const subType = raw.subType?.trim() || null;
  const typeLine =
    [...new Set([type, subType].filter((name) => name != null).map(eventTypeTerm))].join(' / ') ||
    null;

  const distance =
    raw.distance != null && Number.isFinite(raw.distance) ? Number(raw.distance) : null;
  const elevation =
    raw.elevation != null && Number.isFinite(raw.elevation)
      ? Math.round(Number(raw.elevation))
      : null;

  const goals = (raw.goals ?? []).map(mapGoalGlance).filter((g): g is EventGoalGlance => g != null);

  return {
    id: raw.id,
    title,
    date: raw.date ? String(raw.date) : null,
    dateLabel:
      [
        formatEventDateLabel(raw.date),
        lastDayKey !== localDateKey(raw.date) ? formatEventDateLabel(lastDayKey) : null,
      ]
        .filter(Boolean)
        .join(' – ') || null,
    type,
    subType,
    typeLine,
    priority: raw.priority?.trim() || null,
    distanceKm: distance,
    elevationM: elevation,
    locationLabel: formatEventLocation(raw),
    startTime: raw.startTime?.trim() ? formatClockTime(raw.startTime.trim()) : null,
    description: raw.description?.trim() || null,
    websiteUrl: raw.websiteUrl?.trim() || null,
    daysUntil: days,
    countdownLabel: days != null && days >= 0 ? countdownLabel(days) : null,
    goals,
  };
}

export function eventWebPath(id: string): string {
  return `/events/${encodeURIComponent(id)}`;
}
