import { apiFetch } from '@/src/api/client';
import { ApiError } from '@/src/api/errors';
import { t } from '@/src/i18n';
import { localDateYmd, recordingRange } from '@/src/lib/date';

import type {
  ActivityStreamCharts,
  PowerCurveApi,
  PowerCurveCharts,
  WorkoutStreamsApi,
} from './chartTypes';
import {
  type DistanceDisplayUnits,
  mapFuelingPrepGlance,
  mapPlannedDetail,
  mapPlannedListItem,
  mapWorkoutListItem,
  mapWorkoutSummary,
} from './mapActivity';
import { mapActivityStreamCharts, mapPowerCurveCharts } from './mapCharts';
import type {
  ActivityListItem,
  ActivitySummary,
  FuelingPrepApi,
  FuelingPrepGlance,
  PlannedDetail,
  PlannedDetailApi,
  PlannedListItem,
  PlannedListItemApi,
  WorkoutListItemApi,
  WorkoutSummaryApi,
} from './types';
import {
  ACTIVITY_GLANCE_PLANNED_LIMIT,
  ACTIVITY_GLANCE_WORKOUT_MAX_PAGES,
  ACTIVITY_GLANCE_WORKOUT_PAGE_SIZE,
  RECENT_ACTIVITY_LIMIT,
  UPCOMING_PLANNED_LIMIT,
  UPCOMING_WINDOW_DAYS,
} from './types';

async function readErrorMessage(response: Response, fallback: string): Promise<string> {
  try {
    const body = (await response.json()) as { message?: string; statusMessage?: string };
    return body.message || body.statusMessage || fallback;
  } catch {
    return fallback;
  }
}

function toIsoDate(d: Date): string {
  return d.toISOString();
}

export async function fetchRecentActivities(
  limit: number = RECENT_ACTIVITY_LIMIT,
): Promise<ActivityListItem[]> {
  const capped = Math.min(Math.max(limit, 1), RECENT_ACTIVITY_LIMIT);
  const response = await apiFetch(`/api/workouts?limit=${capped}&offset=0`);
  if (!response.ok) {
    throw new ApiError(
      await readErrorMessage(response, `Failed to load workouts (${response.status})`),
      response.status,
    );
  }
  const json = (await response.json()) as WorkoutListItemApi[];
  if (!Array.isArray(json)) return [];
  return json.map(mapWorkoutListItem);
}

export async function fetchUpcomingPlanned(
  options: {
    limit?: number;
    windowDays?: number;
    start?: Date;
  } = {},
): Promise<PlannedListItem[]> {
  const limit = Math.min(
    Math.max(options.limit ?? UPCOMING_PLANNED_LIMIT, 1),
    UPCOMING_PLANNED_LIMIT,
  );
  const windowDays = options.windowDays ?? UPCOMING_WINDOW_DAYS;

  const start = options.start ?? new Date();
  const end = new Date(start);
  end.setDate(end.getDate() + windowDays);

  return fetchPlannedInRange({ start, end, limit });
}

/**
 * Planned workouts from the local day of `start` through the local day of `end`. Their dates
 * are calendar days stored as UTC midnight, so the bounds are the same days in UTC.
 */
async function fetchPlannedInRange(options: {
  start: Date;
  end: Date;
  limit: number;
}): Promise<PlannedListItem[]> {
  const params = new URLSearchParams({
    limit: String(options.limit),
    startDate: `${localDateYmd(options.start)}T00:00:00.000Z`,
    endDate: `${localDateYmd(options.end)}T23:59:59.999Z`,
  });

  const response = await apiFetch(`/api/planned-workouts?${params.toString()}`);
  if (!response.ok) {
    throw new ApiError(
      await readErrorMessage(response, `Failed to load planned workouts (${response.status})`),
      response.status,
    );
  }
  const json = (await response.json()) as PlannedListItemApi[];
  if (!Array.isArray(json)) return [];
  return json.map((row) => mapPlannedListItem(row));
}

/**
 * Workouts for Athlete activity glance — date-ranged, paginated, not Today’s limit-10 list.
 * Runs through the end of the local day of `end`.
 */
export async function fetchWorkoutsForActivityGlance(
  start: Date,
  end: Date,
  timeZone?: string | null,
): Promise<ActivityListItem[]> {
  const all: ActivityListItem[] = [];
  const { first, last } = recordingRange(start, end, timeZone);
  for (let page = 0; page < ACTIVITY_GLANCE_WORKOUT_MAX_PAGES; page += 1) {
    const offset = page * ACTIVITY_GLANCE_WORKOUT_PAGE_SIZE;
    const params = new URLSearchParams({
      limit: String(ACTIVITY_GLANCE_WORKOUT_PAGE_SIZE),
      offset: String(offset),
      startDate: toIsoDate(first),
      endDate: toIsoDate(last),
    });
    const response = await apiFetch(`/api/workouts?${params.toString()}`);
    if (!response.ok) {
      throw new Error(
        await readErrorMessage(response, `Failed to load workouts (${response.status})`),
      );
    }
    const json = (await response.json()) as WorkoutListItemApi[];
    if (!Array.isArray(json) || json.length === 0) break;
    all.push(...json.map(mapWorkoutListItem));
    if (json.length < ACTIVITY_GLANCE_WORKOUT_PAGE_SIZE) break;
  }
  return all;
}

/** Planned workouts for Athlete activity glance window. */
export async function fetchPlannedForActivityGlance(
  start: Date,
  end: Date,
): Promise<PlannedListItem[]> {
  return fetchPlannedInRange({
    start,
    end,
    limit: ACTIVITY_GLANCE_PLANNED_LIMIT,
  });
}

export async function fetchActivitySummary(
  id: string,
  distanceUnits: DistanceDisplayUnits = 'Kilometers',
): Promise<ActivitySummary> {
  const response = await apiFetch(`/api/workouts/${encodeURIComponent(id)}?includeStreams=false`);
  if (!response.ok) {
    throw new ApiError(
      await readErrorMessage(response, `Failed to load workout (${response.status})`),
      response.status,
    );
  }
  const json = (await response.json()) as WorkoutSummaryApi;
  return mapWorkoutSummary(json, distanceUnits);
}

export class AnalyzeWorkoutError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'AnalyzeWorkoutError';
    this.status = status;
  }
}

export async function fetchActivityStreamCharts(id: string): Promise<ActivityStreamCharts | null> {
  const response = await apiFetch(`/api/workouts/${encodeURIComponent(id)}/streams`);
  if (response.status === 404) return null;
  if (!response.ok) {
    throw new Error(
      await readErrorMessage(response, `Failed to load streams (${response.status})`),
    );
  }
  const json = (await response.json()) as WorkoutStreamsApi;
  return mapActivityStreamCharts(json);
}

export async function fetchActivityPowerCurve(id: string): Promise<PowerCurveCharts | null> {
  const response = await apiFetch(`/api/workouts/${encodeURIComponent(id)}/power-curve`);
  if (response.status === 404) return null;
  if (!response.ok) {
    throw new Error(
      await readErrorMessage(response, `Failed to load power curve (${response.status})`),
    );
  }
  const json = (await response.json()) as PowerCurveApi;
  return mapPowerCurveCharts(json);
}

/** Start or regenerate AI analysis (async job). Requires Bearer `workout:write`. */
export async function requestWorkoutAnalysis(id: string): Promise<void> {
  const response = await apiFetch(`/api/workouts/${encodeURIComponent(id)}/analyze`, {
    method: 'POST',
  });
  if (!response.ok) {
    const message = await readErrorMessage(
      response,
      response.status === 403
        ? t('Analysis requires workout write permission. Sign out and sign in again.')
        : `Failed to start analysis (${response.status})`,
    );
    throw new AnalyzeWorkoutError(message, response.status);
  }
}

export async function fetchPlannedWorkoutDetail(id: string): Promise<PlannedDetail> {
  const response = await apiFetch(`/api/planned-workouts/${encodeURIComponent(id)}`);
  if (!response.ok) {
    throw new ApiError(
      await readErrorMessage(response, `Failed to load planned workout (${response.status})`),
      response.status,
    );
  }
  const json = (await response.json()) as PlannedDetailApi;
  return mapPlannedDetail(json);
}

/** @deprecated Prefer fetchPlannedWorkoutDetail — kept for Today callers that need raw JSON. */
export async function fetchPlannedWorkout(id: string): Promise<Record<string, unknown>> {
  const response = await apiFetch(`/api/planned-workouts/${encodeURIComponent(id)}`);
  if (!response.ok) {
    throw new ApiError(`Failed to load planned workout (${response.status})`, response.status);
  }
  return (await response.json()) as Record<string, unknown>;
}

/** Mark planned workout completed. Requires Bearer `workout:write`. */
export async function completePlannedWorkout(
  id: string,
  options: { workoutId?: string; sourceDate?: string } = {},
): Promise<void> {
  const response = await apiFetch(`/api/planned-workouts/${encodeURIComponent(id)}/complete`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      workoutId: options.workoutId ?? null,
      sourceDate: options.sourceDate,
    }),
  });
  if (!response.ok) {
    throw new ApiError(
      await readErrorMessage(
        response,
        response.status === 403
          ? 'Completing a workout requires write permission. Sign out and sign in again.'
          : `Failed to complete workout (${response.status})`,
      ),
      response.status,
    );
  }
}

/** Mark planned workout skipped. Requires Bearer `workout:write`. */
export async function skipPlannedWorkout(id: string, sourceDate?: string): Promise<void> {
  const response = await apiFetch(`/api/planned-workouts/${encodeURIComponent(id)}/skip`, {
    method: 'POST',
    ...(sourceDate
      ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sourceDate }) }
      : {}),
  });
  if (!response.ok) {
    throw new ApiError(
      await readErrorMessage(
        response,
        response.status === 403
          ? 'Skipping a workout requires write permission. Sign out and sign in again.'
          : `Failed to skip workout (${response.status})`,
      ),
      response.status,
    );
  }
}

/** Fueling prep for a planned workout. Requires Bearer `nutrition:read`. Soft-fails to null. */
export async function fetchPlannedFuelingPrep(
  id: string,
  strategy?: string | null,
): Promise<FuelingPrepGlance | null> {
  const response = await apiFetch(`/api/workouts/planned/${encodeURIComponent(id)}/fueling`);
  if (response.status === 401 || response.status === 403 || response.status === 404) {
    return null;
  }
  if (!response.ok) {
    return null;
  }
  const json = (await response.json()) as FuelingPrepApi;
  return mapFuelingPrepGlance(json, strategy);
}
