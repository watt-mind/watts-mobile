import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { useIsOnline } from '@/src/hooks/useOfflineCached';
import { dependentKeys } from '@/src/query/dependencies';
import { refreshQueries } from '@/src/query/refreshQueries';

import { flushPendingWellnessCheckin, loadPendingWellnessCheckin } from './offlineWellnessQueue';

/** Flush queued wellness check-ins when connectivity returns or the app is opened again. */
export function OfflineWellnessFlush() {
  const isOnline = useIsOnline();
  const queryClient = useQueryClient();
  const flushing = useRef(false);
  // A save can be queued while the phone counts as online, so waiting for "online" isn't enough.
  const [foregroundCount, setForegroundCount] = useState(0);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') setForegroundCount((count) => count + 1);
    });
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (!isOnline || flushing.current) return;

    let cancelled = false;
    flushing.current = true;

    void (async () => {
      try {
        const pending = await loadPendingWellnessCheckin();
        if (!pending || cancelled) return;
        const synced = await flushPendingWellnessCheckin();
        if (synced && !cancelled) {
          void refreshQueries(queryClient, ...dependentKeys('weight'));
        }
      } catch (error) {
        console.warn('Failed to flush offline wellness check-in', error);
      } finally {
        flushing.current = false;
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
