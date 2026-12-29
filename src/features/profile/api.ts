import { apiFetch } from '@/src/api/client';
import { ApiError } from '@/src/api/errors';

import { parseAiSettingsLite, parseAthleteProfile } from './mapProfile';
import type {
  AiSettingsLite,
  AiSettingsLitePatch,
  AthleteMetricsPatch,
  AthleteProfile,
  CoachIdentityProfilePatch,
  UnitsLocalePatch,
} from './types';

async function readErrorMessage(response: Response, fallback: string): Promise<string> {
  try {
    const body = (await response.json()) as {
      message?: string;
      statusMessage?: string;
      data?: unknown;
    };
    if (body.message || body.statusMessage) {
      return body.message || body.statusMessage || fallback;
    }
  } catch {
    // ignore parse errors
  }
  return fallback;
}

export async function fetchAthleteProfile(): Promise<AthleteProfile> {
  const response = await apiFetch('/api/profile');
  if (!response.ok) {
    throw new ApiError(
      await readErrorMessage(response, `Failed to load profile (${response.status})`),
      response.status,
    );
  }
  const json = await response.json();
  return parseAthleteProfile(json);
}

export async function patchAthleteMetrics(patch: AthleteMetricsPatch): Promise<AthleteProfile> {
  const response = await apiFetch('/api/profile', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  if (!response.ok) {
    throw new ApiError(
      await readErrorMessage(response, `Failed to save profile (${response.status})`),
      response.status,
    );
  }
  const json = await response.json();
  // PATCH returns `{ success, profile }`; GET returns `{ connected, profile }`.
  return parseAthleteProfile(json);
}

export async function patchUnitsLocale(patch: UnitsLocalePatch): Promise<AthleteProfile> {
  const response = await apiFetch('/api/profile', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  if (!response.ok) {
    throw new ApiError(
      await readErrorMessage(response, `Failed to save units (${response.status})`),
      response.status,
    );
  }
  const json = await response.json();
  return parseAthleteProfile(json);
}

export async function patchCoachLanguage(language: string): Promise<AthleteProfile> {
  const response = await apiFetch('/api/profile', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ language }),
  });
  if (!response.ok) {
    throw new Error(
      await readErrorMessage(response, `Failed to save the language (${response.status})`),
    );
  }
  return { ...parseAthleteProfile(await response.json()), language };
}

export async function patchCoachIdentityProfile(
  patch: CoachIdentityProfilePatch,
): Promise<AthleteProfile> {
  const response = await apiFetch('/api/profile', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  if (!response.ok) {
    throw new Error(
      await readErrorMessage(response, `Failed to save coach identity (${response.status})`),
    );
  }
  const json = await response.json();
  return parseAthleteProfile(json);
}

export async function fetchAiSettingsLite(): Promise<AiSettingsLite> {
  const response = await apiFetch('/api/settings/ai');
  if (!response.ok) {
    throw new Error(
      await readErrorMessage(response, `Failed to load AI settings (${response.status})`),
    );
  }
  const json = await response.json();
  return parseAiSettingsLite(json);
}

export async function patchAiSettingsLite(patch: AiSettingsLitePatch): Promise<AiSettingsLite> {
  const response = await apiFetch('/api/settings/ai', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  if (!response.ok) {
    throw new Error(
      await readErrorMessage(response, `Failed to save AI settings (${response.status})`),
    );
  }
  const json = (await response.json()) as { settings?: unknown };
  return parseAiSettingsLite(json.settings ?? json);
}

/**
 * True when GET /api/settings/ai accepts Bearer. An older server answers a cookie-only 401, which
 * says nothing about the session. Throws when the server didn't say.
 */
export async function isAiSettingsBearerAvailable(): Promise<boolean> {
  const response = await apiFetch('/api/settings/ai', { softUnauthorized: true });
  if (response.ok) return true;
  if ([401, 403, 404].includes(response.status)) return false;
  throw new ApiError(
    await readErrorMessage(response, `Failed to load AI settings (${response.status})`),
    response.status,
  );
}

// Currently unused in-app: account deletion is handed off to the authenticated web
// danger-zone page (see src/features/account/openInstanceWeb.ts). Wiring this
// in-app DELETE path is a separate, deliberate product decision (CW-277).
export async function deleteAthleteAccount(): Promise<void> {
  const response = await apiFetch('/api/profile', {
    method: 'DELETE',
  });
  if (!response.ok) {
    throw new Error(
      await readErrorMessage(response, `Failed to delete account (${response.status})`),
    );
  }
}
