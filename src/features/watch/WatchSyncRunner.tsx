import { useEffect } from 'react';
import { AppState } from 'react-native';

import { useAthleteProfileQuery } from '@/src/features/profile/useProfile';
import { useLocalToday } from '@/src/hooks/useLocalToday';

import { bindWatchCalendar, syncWatchWorkouts } from './watchSync';

/**
 * Updates the workouts on Apple Watch when the app opens. Mounted for a signed-in athlete only.
 * Changes made in the app are sent right away, see `invalidatePlannedWorkoutCaches`.
 */
export function WatchSyncRunner() {
  const profile = useAthleteProfileQuery();
  const zone = profile.data?.timezone ?? null;
  const today = useLocalToday(zone);
  useEffect(() => {
    if (profile.isPending) return;
    const unbind = bindWatchCalendar(zone);
    void syncWatchWorkouts();
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') void syncWatchWorkouts();
    });
    return () => {
      subscription.remove();
      unbind();
    };
  }, [zone, today, profile.isPending]);

  return null;
}
