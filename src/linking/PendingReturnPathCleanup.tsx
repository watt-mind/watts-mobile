import { useSegments } from 'expo-router';
import { useEffect } from 'react';

import { discardReachedReturnPath } from './pendingReturnPath';

/**
 * Drops the path that `+native-intent` stored for a link once the app shows what it points
 * to. Mount it inside the gates of `(app)`: they can still send the athlete to sign-in, setup
 * or the AI permission first, and the path has to survive that.
 */
export function PendingReturnPathCleanup() {
  const segments = useSegments();

  useEffect(() => {
    void discardReachedReturnPath();
  }, [segments]);

  return null;
}
