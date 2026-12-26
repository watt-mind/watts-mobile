import { useEffect } from 'react';
import { AppState } from 'react-native';

import { syncWatchWorkouts } from './watchSync';

/**
 * Updates the workouts on Apple Watch when the app opens. Mounted for a signed-in athlete only.
 * Changes made in the app are sent right away, see `invalidatePlannedWorkoutCaches`.
 */
export function WatchSyncRunner() {
  useEffect(() => {
    void syncWatchWorkouts();
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') void syncWatchWorkouts();
    });
    return () => subscription.remove();
  }, []);

  return null;
}
