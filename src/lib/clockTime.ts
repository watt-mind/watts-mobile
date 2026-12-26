const AM = /^(?:a\.?m?\.?|de\.?|午前|上午)$/;
const PM = /^(?:p\.?m?\.?|du\.?|午後|下午)$/;
const MARK = '[ap](?:\\.?m)?\\.?|d[eu]\\.?|午[前後]|[上下]午';
const TIME = new RegExp(
  `^(${MARK})?\\s*(\\d{1,2})(?:\\s*[:.,h時时点點]\\s*(\\d{2})?|(\\d{2}))?\\s*分?(?:\\s*(?:h|uhr|óra|uur|ч))?\\s*(${MARK})?$`,
);

/** A time as people write it ("7:30", "7.30", "0730", "7:30 PM", "19h30") as "HH:MM", else null. */
export function parseClockTime(text: string): string | null {
  const match = TIME.exec(text.normalize('NFKC').trim().toLowerCase());
  if (!match) return null;
  const [, before, hourText, minuteText, joinedMinutes, after] = match;
  if (before && after) return null;
  const mark = before ?? after;
  let hour = Number(hourText);
  const minute = Number(minuteText ?? joinedMinutes ?? 0);
  if (mark) {
    if (hour < 1 || hour > 12) return null;
    if (AM.test(mark)) hour %= 12;
    else if (PM.test(mark)) hour = (hour % 12) + 12;
  }
  if (hour > 23 || minute > 59) return null;
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}
