import { useState } from 'react';

import { useLocalToday } from '@/src/hooks/useLocalToday';
import { instantDateKey, localDateFromYmd, localDateYmd } from '@/src/lib/date';

/** The day a nutrition screen shows: it follows today until the athlete picks an earlier day. */
export function useSelectedDay(timeZone?: string | null) {
  const today = useLocalToday(timeZone);
  const [pickedDay, setPickedDay] = useState<string | null>(null);
  const selectedDay = pickedDay ?? today;

  const step = (days: number) => {
    const date = localDateFromYmd(selectedDay);
    date.setDate(date.getDate() + days);
    const next = localDateYmd(date);
    setPickedDay(next >= today ? null : next);
  };

  return {
    today,
    selectedDay,
    /** The day a change belongs to. `today` can lag behind the clock for some seconds. */
    dayOfChange: () => pickedDay ?? instantDateKey(new Date(), timeZone)!,
    showPreviousDay: () => step(-1),
    showNextDay: () => step(1),
    showToday: () => setPickedDay(null),
  };
}
