import { apiFetch } from '@/src/api/client';
import { ApiError } from '@/src/api/errors';

import { parseBodyMeasurementsResponse, parseMeasurementEntry } from './mapMeasurements';
import type {
  BodyMeasurementEntry,
  BodyMeasurementsSnapshot,
  CreateBodyMeasurementPayload,
} from './types';

async function readErrorMessage(response: Response, fallback: string): Promise<string> {
  try {
    const body = (await response.json()) as { message?: string; statusMessage?: string };
    return body.message || body.statusMessage || fallback;
  } catch {
    return fallback;
  }
}

export async function fetchBodyMeasurements(limit = 50): Promise<BodyMeasurementsSnapshot> {
  const params = new URLSearchParams({ limit: String(limit) });
  const response = await apiFetch(`/api/body-measurements?${params.toString()}`);
  if (!response.ok) {
    throw new Error(
      await readErrorMessage(response, `Failed to load measurements (${response.status})`),
    );
  }
  return parseBodyMeasurementsResponse(await response.json());
}

/** Resolves to the saved entry, or null when the answer doesn't have it. */
export async function createBodyMeasurement(
  payload: CreateBodyMeasurementPayload,
  existingId?: string,
): Promise<BodyMeasurementEntry | null> {
  const response = await apiFetch(
    existingId
      ? '/api/body-measurements/' + encodeURIComponent(existingId)
      : '/api/body-measurements',
    {
      method: existingId ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
  );
  if (!response.ok) {
    throw new ApiError(
      await readErrorMessage(response, `Failed to save measurement (${response.status})`),
      response.status,
    );
  }
  const body = (await response.json().catch(() => null)) as { entry?: unknown } | null;
  return parseMeasurementEntry(body?.entry);
}

export async function softDeleteBodyMeasurement(id: string): Promise<void> {
  const response = await apiFetch(`/api/body-measurements/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ isDeleted: true }),
  });
  if (!response.ok) {
    throw new Error(
      await readErrorMessage(response, `Failed to delete measurement (${response.status})`),
    );
  }
}
