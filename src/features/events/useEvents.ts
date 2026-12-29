import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { httpStatus } from '@/src/api/errors';
import { useAthleteToday } from '@/src/features/profile/useAthleteToday';
import { syncWatchWorkouts } from '@/src/features/watch/watchSync';
import { changedFields, useEntryWithId } from '@/src/hooks/useEntryWithId';
import { localDateFromYmd } from '@/src/lib/date';
import { dependentKeys } from '@/src/query/dependencies';
import { confirmSave } from '@/src/query/refreshQueries';

import { createEvent, fetchEvent, fetchEvents, saveEvent } from './api';
import { mapEventDetail, mapUpcomingEvents } from './mapEvents';
import type { EventApi } from './types';

export const EVENTS_QUERY_KEY = ['events', 'list'] as const;

export function eventDetailQueryKey(id: string) {
  return ['events', 'detail', id] as const;
}

export function useCreateEventMutation() {
  const queryClient = useQueryClient();
  const submit = useEntryWithId('event', createEvent, {
    related: (a, b) => a.date === b.date,
    async resolve(id, versions, input, check) {
      const event = await fetchEvent(id).catch((error) => {
        if (httpStatus(error) !== 404) throw error;
      });
      check();
      if (!event) return;
      const patch = Object.fromEntries(
        Object.entries(changedFields(versions, input)).map(([field, value]) => [
          field,
          value ?? '',
        ]),
      );
      const saved = Object.fromEntries(Object.entries(event).filter(([, value]) => value != null));
      return saveEvent(
        {
          ...saved,
          title: event.title ?? input.title,
          date: typeof event.date === 'string' ? event.date.slice(0, 10) : input.date,
          ...patch,
          updatedAt: event.updatedAt,
        },
        id,
      );
    },
  });
  return useMutation({
    mutationFn: submit,
    onSuccess: (created) => {
      const id = created?.id;
      void syncWatchWorkouts();
      const keys = dependentKeys('race');
      void confirmSave(queryClient, keys, () => {
        if (!id) return;
        queryClient.setQueryData<EventApi>(eventDetailQueryKey(id), created);
        queryClient.setQueryData<EventApi[]>(EVENTS_QUERY_KEY, (prev) => {
          if (!Array.isArray(prev)) return [created];
          if (prev.some((e) => e.id === id)) {
            return prev.map((e) => (e.id === id ? { ...e, ...created } : e));
          }
          return [created, ...prev];
        });
      });
    },
  });
}

export function useUpcomingEventsQuery() {
  const today = useAthleteToday();
  return useQuery({
    queryKey: EVENTS_QUERY_KEY,
    queryFn: fetchEvents,
    select: (data) => mapUpcomingEvents(data, localDateFromYmd(today)),
    staleTime: 60_000,
  });
}

/** Raw events list for EventGoalWizard selection (no glance mapping). */
export function useEventsListQuery(options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: EVENTS_QUERY_KEY,
    queryFn: fetchEvents,
    enabled: options?.enabled ?? true,
    staleTime: 60_000,
  });
}

export function useEventDetailQuery(id: string | undefined) {
  const today = useAthleteToday();
  return useQuery({
    meta: { detail: true },
    queryKey: eventDetailQueryKey(id ?? ''),
    queryFn: () => fetchEvent(id!),
    enabled: Boolean(id),
    select: (data) => mapEventDetail(data, localDateFromYmd(today)),
    staleTime: 60_000,
  });
}
