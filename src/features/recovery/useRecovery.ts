import { type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { useAthleteProfileQuery } from '@/src/features/profile/useProfile';
import { changedFields, uncertainEntry, useEntryWithId } from '@/src/hooks/useEntryWithId';
import { useLocalToday } from '@/src/hooks/useLocalToday';
import { t } from '@/src/i18n';
import { dependentKeys } from '@/src/query/dependencies';
import { confirmSave, refreshOnUncertainSave } from '@/src/query/refreshQueries';

import {
  createJourneyEvent,
  deleteJourneyEvent,
  fetchRecoveryContext,
  updateJourneyEvent,
} from './api';
import {
  filterActiveToday,
  formFromRecoveryItem,
  withJourneyEvent,
  withoutJourneyEvent,
} from './mapRecovery';
import type { JourneyEventPayload, RecoveryContextItem } from './types';

/** Shared cache for GET /api/recovery-context (unfiltered window). */
export const RECOVERY_CONTEXT_KEY = ['recovery-context', 7] as const;

/** How far back the list of events goes. */
export const RECOVERY_HISTORY_DAYS = 90;

export function useRecoveryContextQuery(days = 7, { enabled = true } = {}) {
  return useQuery({
    enabled,
    queryKey: ['recovery-context', days] as const,
    queryFn: () => fetchRecoveryContext(days),
  });
}

/** Active-today subset derived from the shared recovery-context cache. */
export function useActiveRecoveryQuery() {
  const timeZone = useAthleteProfileQuery().data?.timezone;
  const today = useLocalToday(timeZone);
  const query = useRecoveryContextQuery(7);
  return {
    ...query,
    data: query.data !== undefined ? filterActiveToday(query.data, today, timeZone) : undefined,
  };
}

function showEvents(
  queryClient: QueryClient,
  change: (items: RecoveryContextItem[]) => RecoveryContextItem[],
): void {
  const queryKey = ['recovery-context'];
  void confirmSave(queryClient, dependentKeys('recovery'), () =>
    queryClient.setQueriesData<RecoveryContextItem[]>(
      { queryKey },
      (items) => items && change(items),
    ),
  );
}

export function useCreateJourneyEvent() {
  const queryClient = useQueryClient();
  const submit = useEntryWithId(
    'symptom',
    (entry: JourneyEventPayload, creationId) => createJourneyEvent({ ...entry, creationId }),
    {
      related: (a, b) => a.timestamp === b.timestamp,
      async resolve(id, original, input, check) {
        const items = await fetchRecoveryContext(RECOVERY_HISTORY_DAYS);
        check();
        const matches = items.filter(
          (item) =>
            item.kind === 'journey_event' &&
            item.startAt === original.timestamp &&
            item.category === original.category &&
            item.metadata?.eventType === original.eventType &&
            item.severity === original.severity &&
            (item.description ?? '') === (original.description ?? ''),
        );
        const exact = items.find((item) => item.sourceRecordId === id);
        if (!exact && matches.length > 1) throw uncertainEntry();
        const saved = exact ?? matches[0];
        if (!saved) {
          if (Date.parse(original.timestamp) < Date.now() - 89 * 86400000) throw uncertainEntry();
          return;
        }
        await updateJourneyEvent(
          saved.sourceRecordId,
          saved.supportsPartialEdit ? changedFields(original, input) : input,
        );
        return saved.sourceRecordId;
      },
    },
  );
  return useMutation({
    mutationFn: (payload: JourneyEventPayload) => {
      // Older servers deduplicate by exact timestamp. Keep deliberate repeats within the chosen second.
      const times = new Set(
        queryClient
          .getQueriesData<RecoveryContextItem[]>({ queryKey: ['recovery-context'] })
          .flatMap(
            ([, items]) =>
              items?.filter((item) => item.kind === 'journey_event').map((item) => item.startAt) ??
              [],
          ),
      );
      let timestamp = payload.timestamp;
      while (times.has(timestamp)) {
        const next = Date.parse(timestamp) + 1;
        if (next > Date.now() || next % 1000 === 0) throw uncertainEntry();
        timestamp = new Date(next).toISOString();
      }
      return submit({ ...payload, timestamp });
    },
    onSuccess: (id, payload) => {
      showEvents(queryClient, (items) => (id ? withJourneyEvent(items, id, payload) : items));
    },
  });
}

export function useUpdateJourneyEvent() {
  const queryClient = useQueryClient();
  return useMutation({
    onError: refreshOnUncertainSave(queryClient, ...dependentKeys('recovery')),
    mutationFn: async ({
      id,
      payload,
      original,
      partial,
    }: {
      id: string;
      payload: JourneyEventPayload;
      original?: JourneyEventPayload;
      partial?: boolean;
    }) => {
      const patch: Partial<JourneyEventPayload> = { ...payload };
      if (original) {
        for (const key of Object.keys(patch) as (keyof JourneyEventPayload)[]) {
          if (patch[key] === original[key]) delete patch[key];
        }
        if (!Object.keys(patch).length) return null;
        if (!partial) {
          // Older servers require all four fields even for a note-only edit.
          const current = (await fetchRecoveryContext(RECOVERY_HISTORY_DAYS)).find(
            (item) => item.kind === 'journey_event' && item.sourceRecordId === id,
          );
          if (!current) throw new Error(t('This recovery event is no longer available.'));
          const latest = formFromRecoveryItem(current).original!.payload;
          patch.timestamp ??= latest.timestamp;
          patch.category ??= latest.category;
          patch.eventType ??= latest.eventType;
          patch.severity ??= latest.severity;
        }
      }
      const saved = await updateJourneyEvent(id, patch);
      return { ...payload, ...patch, ...saved };
    },
    onSuccess: (saved, { id }) => {
      if (saved) showEvents(queryClient, (items) => withJourneyEvent(items, id, saved));
    },
  });
}

export function useDeleteJourneyEvent() {
  const queryClient = useQueryClient();
  return useMutation({
    onError: refreshOnUncertainSave(queryClient, ...dependentKeys('recovery')),
    mutationFn: (id: string) => deleteJourneyEvent(id),
    onSuccess: (_result, id) => {
      showEvents(queryClient, (items) => withoutJourneyEvent(items, id));
    },
  });
}
