import { File, Paths } from 'expo-file-system';

import { apiFetch } from '@/src/api/client';

import { buildMinimalFit, fitFilename } from './buildMinimalFit';
import type { PlatformWorkoutSession } from './types';

export type UploadWorkoutResult = {
  remoteWorkoutId?: string;
  duplicate?: boolean;
  /** Not processed yet. With a `remoteWorkoutId`, that workout still holds the older file. */
  queued: boolean;
  /**
   * Set when the server only looked the file up. Older servers don't know the question and
   * take the file as an upload.
   */
  confirmed?: 'stored' | 'queued' | 'unknown';
};

export async function uploadPlatformWorkout(
  session: PlatformWorkoutSession,
  options: { refreshExisting?: boolean; confirmOnly?: boolean } = {},
): Promise<UploadWorkoutResult> {
  const fitBytes = buildMinimalFit(session);
  const filename = fitFilename(session);
  const cacheFile = new File(Paths.cache, filename);

  try {
    if (cacheFile.exists) {
      cacheFile.delete();
    }
    cacheFile.create();
    cacheFile.writeSync(fitBytes);

    const form = new FormData();
    // Expo's fetch serializes FormData itself and rejects RN-style `{uri}` parts;
    // the expo-file-system File implements the Blob interface it expects.
    form.append('file', cacheFile, filename);
    form.append(
      'metadata',
      JSON.stringify({
        source: session.platform,
        platform: session.platform,
        platformSessionId: session.platformSessionId,
        startedAt: session.startedAt,
        endedAt: session.endedAt,
        sportType: session.sportType,
      }),
    );
    // Without this the server keeps the file it already has for this workout.
    if (options.refreshExisting) form.append('refreshExisting', 'true');
    // Asks whether this very file is processed, without storing or queueing it.
    if (options.confirmOnly) form.append('confirmOnly', 'true');
    if (session.title) {
      form.append('name', session.title);
    }

    const response = await apiFetch('/api/workouts/upload-fit', {
      method: 'POST',
      body: form,
    });
    const body = (await response.json().catch(() => null)) as {
      success?: boolean;
      confirmOnly?: boolean;
      message?: string;
      statusMessage?: string;
      results?: {
        duplicates?: number;
        processed?: number;
        failed?: number;
        errors?: string[];
        items?: { workoutId?: string; state?: string; refreshed?: boolean }[];
      };
      data?: { id?: string };
      id?: string;
    } | null;

    const answer = body?.results?.items?.[0];
    if (response.ok && body?.confirmOnly && answer && answer.state !== 'failed') {
      const confirmed = answer.refreshed
        ? 'stored'
        : answer.state === 'queued'
          ? 'queued'
          : 'unknown';
      return {
        remoteWorkoutId: answer.workoutId,
        queued: confirmed !== 'stored',
        confirmed,
      };
    }

    if (!response.ok || body?.success === false || (body?.results?.failed ?? 0) > 0) {
      const detail = body?.results?.errors?.filter(Boolean).join('; ');
      throw new Error(
        detail ||
          body?.message ||
          body?.statusMessage ||
          `Workout sync failed (${response.status})`,
      );
    }

    const accepted = (body?.results?.processed ?? 0) + (body?.results?.duplicates ?? 0) > 0;
    if (!accepted) throw new Error(body?.message || 'Workout upload was not accepted');
    // A known file, or the workout it refreshes, can still be waiting for processing.
    const stillQueued = body?.results?.items?.some((item) => item.state === 'queued') ?? false;
    const duplicate = (body?.results?.duplicates ?? 0) > 0 && !stillQueued;
    const remoteWorkoutId =
      body?.results?.items?.find((item) => item.workoutId)?.workoutId ?? body?.data?.id ?? body?.id;
    return { remoteWorkoutId, duplicate, queued: stillQueued || !remoteWorkoutId };
  } finally {
    try {
      if (cacheFile.exists) cacheFile.delete();
    } catch {
      // Cache cleanup is best-effort and must not change upload outcome.
    }
  }
}
