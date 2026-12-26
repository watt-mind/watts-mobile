import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';

import { confirmSave } from '@/src/query/refreshQueries';

import {
  createJourneyEvent,
  deleteJourneyEvent,
  fetchRecoveryContext,
  updateJourneyEvent,
} from './api';
import { filterActiveToday, withJourneyEvent, withoutJourneyEvent } from './mapRecovery';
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
  const query = useRecoveryContextQuery(7);
  return {
    ...query,
    data: query.data !== undefined ? filterActiveToday(query.data) : undefined,
  };
}

function showEvents(
  queryClient: QueryClient,
  change: (items: RecoveryContextItem[]) => RecoveryContextItem[],
): void {
  const queryKey = ['recovery-context'];
  void confirmSave(queryClient, [queryKey], () =>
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
    mutationFn: ({ id, payload }: { id: string; payload: JourneyEventPayload }) =>
      updateJourneyEvent(id, payload),
    onSuccess: (_result, { id, payload }) => {
      showEvents(queryClient, (items) => withJourneyEvent(items, id, payload));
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
