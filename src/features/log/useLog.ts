import { onlineManager, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { isReachabilityError } from '@/src/api/errors';
import { useLocalToday } from '@/src/hooks/useLocalToday';

import { fetchTodayWellness, saveWellnessCheckin } from './api';
import {
  enqueueWellnessCheckin,
  retireSupersededWellness,
  wellnessQueueSession,
  wellnessQueueTimestamp,
} from './offlineWellnessQueue';
import type { WellnessUploadPayload } from './types';

export const TODAY_WELLNESS_KEY = ['wellness', 'today'] as const;

export type SaveWellnessResult = {
  /** True when the payload was queued locally and will sync on reconnect. */
  queuedOffline: boolean;
};

export function useTodayWellnessQuery() {
  // Yesterday's check-in, kept in the cache, must not count as today's.
  const today = useLocalToday();
  return useQuery({
    queryKey: [...TODAY_WELLNESS_KEY, today],
    queryFn: () => fetchTodayWellness(today),
  });
}

export function useSaveWellnessCheckin() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (payload: WellnessUploadPayload): Promise<SaveWellnessResult> => {
      const session = wellnessQueueSession();
      const startedAt = wellnessQueueTimestamp();
      const queue = async (): Promise<SaveWellnessResult> => {
        if (!(await enqueueWellnessCheckin(payload, session))) {
          throw new Error('Account changed before the check-in was saved');
        }
        return { queuedOffline: true };
      };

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
    },
    onSuccess: async (result) => {
      if (!result.queuedOffline) {
        await queryClient.invalidateQueries({ queryKey: TODAY_WELLNESS_KEY });
      }
    },
  });
}
