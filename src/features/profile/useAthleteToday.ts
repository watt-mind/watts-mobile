import { useLocalToday } from '@/src/hooks/useLocalToday';
import { instantDateKey } from '@/src/lib/date';

import { useAthleteProfileQuery } from './useProfile';

/** Today (YYYY-MM-DD) in the time zone of the profile, by which the server keeps its days. */
export function useAthleteToday(): string {
  return useLocalToday(useAthleteProfileQuery().data?.timezone);
}

/** Read at the press, even between midnight and the next day notification. */
export function useAthleteDayAtPress() {
  const zone = useAthleteProfileQuery().data?.timezone;
  return () => instantDateKey(new Date(), zone)!;
}
