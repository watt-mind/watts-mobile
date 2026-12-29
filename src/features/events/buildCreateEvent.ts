import { addLocalMonthsYmd, isValidCalendarYmd } from '@/src/features/log/mapLogForm';
import { t } from '@/src/i18n';
import { parseClockTime } from '@/src/lib/clockTime';
import { ymdToWireDate } from '@/src/lib/wireDate';

import type { CreateEventInput, EventPriority } from './types';

export type EventCreateFormValues = {
  title: string;
  /** YYYY-MM-DD */
  date: string;
  type: string;
  priority: EventPriority | '';
  location: string;
  description: string;
  startTime: string;
};

export const EVENT_TYPE_OPTIONS = [
  { id: 'Ride', label: t('Ride') },
  { id: 'Run', label: t('Run') },
  { id: 'Swim', label: t('Swim') },
  { id: 'Triathlon', label: t('Triathlon') },
  { id: 'Other', label: t('Other') },
] as const;

export const EVENT_PRIORITY_OPTIONS: { id: EventPriority | ''; label: string }[] = [
  { id: '', label: t('None') },
  { id: 'A', label: 'A' },
  { id: 'B', label: 'B' },
  { id: 'C', label: 'C' },
];

export function defaultEventDateYmd(monthsAhead = 2, from?: Date): string {
  return addLocalMonthsYmd(monthsAhead, from);
}

export type EventFormErrors = Partial<Record<'title' | 'date' | 'startTime', string>>;

export function eventFormErrors(values: EventCreateFormValues): EventFormErrors {
  const errors: EventFormErrors = {};
  if (!values.title.trim()) errors.title = t('Enter an event title.');
  if (!isValidCalendarYmd(values.date.trim())) {
    errors.date = t('Enter a valid date as YYYY-MM-DD.');
  }
  if (values.startTime.trim() && !parseClockTime(values.startTime)) {
    errors.startTime = t('Enter a time such as 7:30 or 19:30.');
  }
  return errors;
}

export function buildCreateEventInput(values: EventCreateFormValues): CreateEventInput {
  const input: CreateEventInput = {
    title: values.title.trim(),
    date: ymdToWireDate(values.date.trim()),
  };
  if (values.type.trim()) input.type = values.type.trim();
  if (values.priority) input.priority = values.priority;
  if (values.location.trim()) input.location = values.location.trim();
  if (values.description.trim()) input.description = values.description.trim();
  const startTime = parseClockTime(values.startTime);
  if (startTime) input.startTime = startTime;
  return input;
}
