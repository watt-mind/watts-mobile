import type { QueryClient } from '@tanstack/react-query';

import { instantDateKey } from '@/src/lib/date';

import type { AthleteProfile } from './types';

export const ATHLETE_PROFILE_KEY = ['profile', 'athlete'] as const;

export function currentProfileDay(client: QueryClient) {
  const timeZone = client.getQueryData<AthleteProfile>(ATHLETE_PROFILE_KEY)?.timezone;
  return { timeZone, day: instantDateKey(new Date(), timeZone)! };
}
