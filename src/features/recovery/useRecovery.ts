import { type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { useAthleteProfileQuery } from '@/src/features/profile/useProfile';
import { useLocalToday } from '@/src/hooks/useLocalToday';
import { t } from '@/src/i18n';
import { dependentKeys } from '@/src/query/dependencies';
import { confirmSave } from '@/src/query/refreshQueries';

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
  return useMutation({
    mutationFn: (payload: JourneyEventPayload) => createJourneyEvent(payload),
    onSuccess: (id, payload) => {
      showEvents(queryClient, (items) => (id ? withJourneyEvent(items, id, payload) : items));
    },
  });
}

export function useUpdateJourneyEvent() {
  const queryClient = useQueryClient();
  return useMutation({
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
    mutationFn: (id: string) => deleteJourneyEvent(id),
    onSuccess: (_result, id) => {
      showEvents(queryClient, (items) => withoutJourneyEvent(items, id));
    },
  });
}
