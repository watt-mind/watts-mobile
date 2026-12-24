import { apiFetch } from '@/src/api/client';
import { ApiError } from '@/src/api/errors';

const PATH = '/api/user/ai-consent';
const LOOKUP_TIMEOUT_MS = 5_000;

export type AccountAiConsent = {
  /** Null while the account has never answered. */
  granted: boolean | null;
  version: string | null;
};

/** What the account answered on any device, or null when the server doesn't say. */
export async function fetchAccountAiConsent(): Promise<AccountAiConsent | null> {
  try {
    const response = await apiFetch(PATH, { timeoutMs: LOOKUP_TIMEOUT_MS });
    return response.ok ? ((await response.json()) as AccountAiConsent) : null;
  } catch {
    return null;
  }
}

/** Store the answer for the whole account, so processing on the server follows it too. */
export async function saveAccountAiConsent(granted: boolean, version: string): Promise<void> {
  const response = await apiFetch(PATH, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ granted, version }),
  });
  // Older servers only know the answer kept on the device.
  if (!response.ok && response.status !== 404) {
    throw new ApiError(`Could not save the AI permission (${response.status})`, response.status);
  }
}
