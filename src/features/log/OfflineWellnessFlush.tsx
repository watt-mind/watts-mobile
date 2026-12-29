import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Alert, AppState } from 'react-native';

import { formatFullDayLabel } from '@/src/features/plans/formatPlanCopy';
import { useIsOnline } from '@/src/hooks/useOfflineCached';
import { t } from '@/src/i18n';
import { dependentKeys } from '@/src/query/dependencies';
import { refreshQueries } from '@/src/query/refreshQueries';

import {
  flushPendingWellnessCheckin,
  loadPendingWellnessCheckin,
  type RefusedWellness,
  wellnessQueueSession,
} from './offlineWellnessQueue';
import type { WellnessDay } from './types';
import { TODAY_WELLNESS_KEY } from './useLog';

function tellRefused(refused: RefusedWellness[]) {
  const labels = {
    mood: t('Mood'),
    stress: t('Stress'),
    fatigue: t('Fatigue'),
    soreness: t('Soreness'),
    sleepHours: t('Sleep'),
    weight: t('Weight'),
    comments: t('Notes'),
  };
  Alert.alert(
    t('Some check-in values were not saved'),
    refused
      .map(
        ({ date, fields }) =>
          `${formatFullDayLabel(date)}: ${fields.map((field) => labels[field]).join(', ')}`,
      )
      .join('\n'),
  );
}

/** Flush queued wellness check-ins when connectivity returns or the app is opened again. */
export function OfflineWellnessFlush() {
  const isOnline = useIsOnline();
  const queryClient = useQueryClient();
  const flushing = useRef(false);
  const requested = useRef(false);
  // A save can be queued while the phone counts as online, so waiting for "online" isn't enough.
  const [foregroundCount, setForegroundCount] = useState(0);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') setForegroundCount((count) => count + 1);
    });
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (!isOnline) return;
    if (flushing.current) {
      requested.current = true;
      return;
    }
    requested.current = false;

    let cancelled = false;
    flushing.current = true;

    void (async () => {
      try {
        const pending = await loadPendingWellnessCheckin();
        if (!pending || cancelled) return;
        const refused: RefusedWellness[] = [];
        const session = wellnessQueueSession();
        let synced = false;
        try {
          synced = await flushPendingWellnessCheckin((values) => {
            refused.push(values);
            const queryKey = [...TODAY_WELLNESS_KEY, values.date];
            void queryClient.cancelQueries({ queryKey });
            queryClient.setQueryData<WellnessDay | null>(queryKey, (day) => {
              if (!day) return day;
              const next = { ...day };
              for (const field of values.fields) next[field] = null;
              return next;
            });
          });
        } finally {
          if (session === wellnessQueueSession()) {
            if (synced || refused.length)
              void refreshQueries(queryClient, ...dependentKeys('weight'));
            if (refused.length) tellRefused(refused);
          }
        }
      } catch (error) {
        console.warn('Failed to flush offline wellness check-in', error);
      } finally {
        flushing.current = false;
        if (requested.current) setForegroundCount((count) => count + 1);
      }
    })();

    return () => {
      cancelled = true;
      // Do NOT reset flushing.current here: the async flush above may still
      // be in flight (POST + clear-if-unchanged). Resetting the guard on
      // effect cleanup (e.g. isOnline flapping or queryClient identity
      // change) would let a second overlapping flush start and race with
      // the first. The guard is only cleared in the `finally` below, once
      // the in-flight flush has actually completed.
    };
  }, [isOnline, foregroundCount, queryClient]);

  return null;
}
