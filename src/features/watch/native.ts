import { requireOptionalNativeModule } from 'expo';

import type { WatchWorkoutsNativeModule } from './types';

const native = requireOptionalNativeModule<WatchWorkoutsNativeModule>('WatchWorkouts');

/** The Workout app on Apple Watch, or null where it can't be reached: Android and iOS 16. */
export function watchWorkouts(): WatchWorkoutsNativeModule | null {
  return native?.isSupported() ? native : null;
}
