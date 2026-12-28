import { useLocalToday } from '@/src/hooks/useLocalToday';

import { useAthleteProfileQuery } from './useProfile';

/** Today (YYYY-MM-DD) in the time zone of the profile, by which the server keeps its days. */
export function useAthleteToday(): string {
  return useLocalToday(useAthleteProfileQuery().data?.timezone);
}
