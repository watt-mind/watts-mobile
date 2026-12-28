import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { instantDateKey } from '@/src/lib/date';

const CHECK_INTERVAL_MS = 30_000;

function subscribe(onChange: () => void): () => void {
  // React compares snapshots, so these checks only re-render when the date really changed.
  const timer = setInterval(onChange, CHECK_INTERVAL_MS);
  const subscription = AppState.addEventListener('change', onChange);
  return () => {
    clearInterval(timer);
    subscription.remove();
  };
}

/** Today's local date (YYYY-MM-DD), updated at midnight and when the app is opened again. */
export function useLocalToday(timeZone?: string | null): string {
  return useSyncExternalStore(
    subscribe,
    () => instantDateKey(new Date(), timeZone)!,
    () => instantDateKey(new Date(), timeZone)!,
  );
}
