import { apiFetch } from '@/src/api/client';
import { ApiError } from '@/src/api/errors';

import {
  buildSportSettingsUpsertPayload,
  parseSportProfilesFromProfileResponse,
} from './mapSports';
import type { SportProfile, SportThresholdPatch } from './types';

async function readErrorMessage(response: Response, fallback: string): Promise<string> {
  try {
    const body = (await response.json()) as { message?: string; statusMessage?: string };
    return body.message || body.statusMessage || fallback;
  } catch {
    return fallback;
  }
}

export async function fetchSportProfiles(): Promise<SportProfile[]> {
  const response = await apiFetch('/api/profile');
  if (!response.ok) {
    throw new ApiError(
      await readErrorMessage(response, `Failed to load sport profiles (${response.status})`),
      response.status,
    );
  }
  const json = await response.json();
  return parseSportProfilesFromProfileResponse(json);
}

export async function patchSportProfileThresholds(
  profile: SportProfile,
  patch: SportThresholdPatch,
): Promise<SportProfile[]> {
  // The server takes the whole profile, so the one on screen would put back what has changed
  // elsewhere since it was loaded.
  const profiles = await fetchSportProfiles();
  const current = profiles.find((item) => item.id === profile.id);
  if (!current) throw new Error('Sport profile not found');
  const sportSettings = buildSportSettingsUpsertPayload(current, patch);
  const response = await apiFetch('/api/profile', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sportSettings }),
  });
  if (!response.ok) {
    throw new ApiError(
      await readErrorMessage(response, `Failed to save sport profile (${response.status})`),
      response.status,
    );
  }
  const json = await response.json();
  // The answer lists the saved profile, but not always the others.
  const saved = parseSportProfilesFromProfileResponse(json);
  if (saved.length === 0) return fetchSportProfiles();
  return profiles.map((item) => saved.find((row) => row.id === item.id) ?? item);
}
