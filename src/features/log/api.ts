import { apiFetch } from '@/src/api/client';
import { ApiError } from '@/src/api/errors';
import {
  assertAuthSessionCurrent,
  getAuthSessionGeneration,
} from '@/src/auth/authSessionGeneration';

import { localDateYmd } from '@/src/lib/date';
import { pickTodayWellness } from './mapLogForm';
import type { WellnessDay, WellnessUploadPayload } from './types';

export async function fetchTodayWellness(
  today: string = localDateYmd(),
): Promise<WellnessDay | null> {
  // Days are stored at midnight UTC. Without a range the list ends at the current instant,
  // which east of UTC is before today's day until the morning is over.
  const params = new URLSearchParams({
    startDate: `${today}T00:00:00.000Z`,
    endDate: `${today}T23:59:59.999Z`,
  });
  const response = await apiFetch(`/api/wellness?${params.toString()}`);
  if (!response.ok) {
    throw new ApiError(`Failed to load wellness (${response.status})`, response.status);
  }
  const rows = (await response.json()) as unknown[];
  return pickTodayWellness(rows, today);
}

export async function saveWellnessCheckin(payload: WellnessUploadPayload): Promise<void> {
  const generation = getAuthSessionGeneration();
  const { date, ...fields } = payload;
  const entries = Object.entries(fields);
  const filled = entries.filter(([, value]) => value != null);
  const cleared = entries.filter(([, value]) => value === null);

  if (filled.length > 0) {
    await sendWellness('/api/wellness', 'POST', { date, ...Object.fromEntries(filled) });
  }
  if (cleared.length > 0) {
    // The upload only takes values. Clearing one is an edit of the saved day.
    const body = Object.fromEntries(cleared);
    if ('sleepHours' in body) body.sleepSecs = null;
    assertAuthSessionCurrent(generation);
    await sendWellness(`/api/wellness/${date}`, 'PATCH', body);
  }
}

async function sendWellness(
  path: string,
  method: 'POST' | 'PATCH',
  body: Record<string, unknown>,
): Promise<void> {
  const response = await apiFetch(path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  // Nothing saved for that day: there is nothing to clear.
  if (method === 'PATCH' && response.status === 404) return;

  if (!response.ok) {
    let message = `Save failed (${response.status})`;
    try {
      const body = (await response.json()) as { message?: string; statusMessage?: string };
      message = body.message || body.statusMessage || message;
    } catch {
      // ignore
    }
    throw new ApiError(message, response.status);
  }
}
