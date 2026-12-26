import { apiFetch } from '@/src/api/client';
import { ApiError } from '@/src/api/errors';

import type { WatchWorkout } from './types';

/** Planned workouts that are still to do, from day `start` through day `end` (YYYY-MM-DD). */
export async function fetchWatchWorkouts(start: string, end: string): Promise<WatchWorkout[]> {
  const params = new URLSearchParams({ start, end });
  const response = await apiFetch(`/api/workouts/planned/watch?${params.toString()}`);
  if (!response.ok) {
    throw new ApiError(
      await readErrorMessage(
        response,
        `Failed to load workouts for the watch (${response.status})`,
      ),
      response.status,
    );
  }
  const json = (await response.json()) as { workouts?: WatchWorkout[] };
  return Array.isArray(json.workouts) ? json.workouts : [];
}
