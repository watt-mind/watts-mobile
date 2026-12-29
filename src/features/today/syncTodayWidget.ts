import { Platform } from 'react-native';

import { formatDuration } from '@/src/features/today/mapTodayPayload';
import type { TodayViewModel } from '@/src/features/today/types';
import { t } from '@/src/i18n';
import { instantDateKey, localDateFromYmd, localDateKey, recordingRange } from '@/src/lib/date';
import { humanizeWorkoutType } from '@/src/lib/humanizeWorkoutType';

import type { TodaySessionWidgetProps } from '../../../widgets/TodaySessionWidget';

/** Back to the widget's own placeholder texts, so it shows nothing about the previous account. */
export async function clearTodayWidget(): Promise<void> {
  if (Platform.OS !== 'ios') return;
  const widget = (await import('../../../widgets/TodaySessionWidget')).default;
  widget.updateSnapshot(emptyWidget());
}

function emptyWidget(): TodaySessionWidgetProps {
  return {
    heading: t('TODAY'),
    actionLabel: t('Open Coach Watts'),
    sessionTitle: t('No session loaded'),
    metaLine: '',
  };
}

/**
 * Push Today payload into the iOS home-screen widget (no-op on other platforms). At the athlete’s
 * midnight the widget empties itself, so yesterday's session never stands under "Today".
 */
export async function syncTodayWidget(
  data: TodayViewModel | undefined,
  timeZone?: string | null,
): Promise<void> {
  if (Platform.OS !== 'ios' || !data) return;
  try {
    const widget = (await import('../../../widgets/TodaySessionWidget')).default;
    const planned = data.plannedWorkout;
    const meta = planned
      ? [
          humanizeWorkoutType(planned.type),
          formatDuration(planned.durationSec),
          planned.tss != null ? t('TSS {tss}', { tss: Math.round(planned.tss) }) : null,
        ]
          .filter(Boolean)
          .join(' · ')
      : data.action === 'rest'
        ? t('Rest day')
        : '';
    const now = new Date();
    const day = instantDateKey(now, timeZone)!;
    const represented = localDateKey((data.raw as { date?: string } | null)?.date ?? planned?.date);
    if (represented && represented !== day) {
      widget.updateSnapshot(emptyWidget());
      return;
    }
    const date = localDateFromYmd(day);
    const midnight = new Date(recordingRange(date, date, timeZone).last.getTime() + 1);
    const today: TodaySessionWidgetProps = {
      heading: t('TODAY'),
      actionLabel:
        planned?.settledLabel ||
        data.actionLabel ||
        (data.action === 'rest' ? t('Rest') : t('Train')),
      sessionTitle:
        planned?.title ?? (data.action === 'rest' ? t('Recovery') : t('No planned workout')),
      metaLine: meta,
    };
    widget.updateTimeline([
      { date: now, props: today },
      { date: midnight, props: emptyWidget() },
    ]);
  } catch {
    // Widget native target missing until rebuild — ignore.
  }
}
