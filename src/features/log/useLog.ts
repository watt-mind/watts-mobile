import { onlineManager, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { isReachabilityError } from '@/src/api/errors';
import { useLocalToday } from '@/src/hooks/useLocalToday';
import { dependentKeys } from '@/src/query/dependencies';
import { confirmSave } from '@/src/query/refreshQueries';

import { fetchTodayWellness, saveWellnessCheckin } from './api';
import {
  enqueueWellnessCheckin,
  loadPendingWellnessCheckins,
  retireSupersededWellness,
  wellnessQueueSession,
  wellnessQueueTimestamp,
  withWellnessUpload,
} from './offlineWellnessQueue';
import type { WellnessDay, WellnessUploadPayload } from './types';

export const TODAY_WELLNESS_KEY = ['wellness', 'today'] as const;

function emptyWellnessDay(date: string): WellnessDay {
  return {
    id: `queued-${date}`,
    date,
    mood: null,
    stress: null,
    fatigue: null,
    soreness: null,
    sleepHours: null,
    comments: null,
    weight: null,
  };
}

export type SaveWellnessResult = {
  /** True when the payload was queued locally and will sync on reconnect. */
  queuedOffline: boolean;
};

export function useTodayWellnessQuery(timeZone?: string | null) {
  // Yesterday's check-in, kept in the cache, must not count as today's.
  const today = useLocalToday(timeZone);
  return useQuery({
    queryKey: [...TODAY_WELLNESS_KEY, today],
    queryFn: async () => {
      const saved = await fetchTodayWellness(today);
      const pending = (await loadPendingWellnessCheckins()).find(
        (entry) => entry.payload.date === today,
      );
      return pending ? { ...(saved ?? emptyWellnessDay(today)), ...pending.payload } : saved;
    },
  });
}

export function useSaveWellnessCheckin() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (payload: WellnessUploadPayload): Promise<SaveWellnessResult> => {
      const session = wellnessQueueSession();
      const assertSameAccount = (same: boolean) => {
        if (!same) throw new Error('Account changed before the check-in was saved');
      };
      const queue = async (): Promise<SaveWellnessResult> => {
        assertSameAccount(await enqueueWellnessCheckin(payload, session));
        return { queuedOffline: true };
      };

      return withWellnessUpload(payload.date, session, async () => {
        assertSameAccount(session === wellnessQueueSession());
        const startedAt = wellnessQueueTimestamp();
        if (!onlineManager.isOnline()) return queue();
        try {
          await saveWellnessCheckin(payload);
        } catch (err) {
          // Network blip with a still-"online" manager — queue instead of losing the field check-in.
          if (isReachabilityError(err)) return queue();
          throw err;
        }
        await retireSupersededWellness(payload, startedAt, session);
        return { queuedOffline: false };
      });
    },
    onSuccess: (result, payload) => {
      // Show the new values, or a later edit is compared with the old ones and lost.
      const showSaved = () =>
        queryClient.setQueryData<WellnessDay | null>(
          [...TODAY_WELLNESS_KEY, payload.date],
          (saved) => ({ ...(saved ?? emptyWellnessDay(payload.date)), ...payload }),
        );
      if (result.queuedOffline) {
        // The server doesn't have them yet, so there is nothing to read again.
        void queryClient.cancelQueries({ queryKey: TODAY_WELLNESS_KEY });
        showSaved();
      } else {
        void confirmSave(
          queryClient,
          dependentKeys('weight' in payload ? 'weight' : 'wellness'),
          showSaved,
        );
      }
    },
  });
}
