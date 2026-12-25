import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { refreshQueries } from '@/src/query/refreshQueries';

import {
  createJourneyEvent,
  deleteJourneyEvent,
  fetchRecoveryContext,
  updateJourneyEvent,
} from './api';
import { filterActiveToday } from './mapRecovery';
import type { JourneyEventPayload } from './types';

/** Shared cache for GET /api/recovery-context (unfiltered window). */
export const RECOVERY_CONTEXT_KEY = ['recovery-context', 7] as const;

export function useRecoveryContextQuery(days = 7) {
  return useQuery({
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

export function useCreateJourneyEvent() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: JourneyEventPayload) => createJourneyEvent(payload),
    onSuccess: () => {
      void refreshQueries(queryClient, ['recovery-context']);
    },
  });
}

export function useUpdateJourneyEvent() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: JourneyEventPayload }) =>
      updateJourneyEvent(id, payload),
    onSuccess: () => {
      void refreshQueries(queryClient, ['recovery-context']);
    },
  });
}

export function useDeleteJourneyEvent() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteJourneyEvent(id),
    onSuccess: () => {
      void refreshQueries(queryClient, ['recovery-context']);
    },
  });
}
