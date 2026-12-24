import { Platform } from 'react-native';

import { formatDuration } from '@/src/features/today/mapTodayPayload';
import type { TodayViewModel } from '@/src/features/today/types';
import { humanizeWorkoutType } from '@/src/lib/humanizeWorkoutType';
import { t } from '@/src/i18n';

/** Back to the widget's own placeholder texts, so it shows nothing about the previous account. */
export async function clearTodayWidget(): Promise<void> {
  if (Platform.OS !== 'ios') return;
  const widget = (await import('../../../widgets/TodaySessionWidget')).default;
  widget.updateSnapshot({
    heading: t('TODAY'),
    actionLabel: t('Open Coach Watts'),
    sessionTitle: t('No session loaded'),
    metaLine: '',
  });
}

/** Push Today payload into the iOS home-screen widget (no-op on other platforms). */
export async function syncTodayWidget(data: TodayViewModel | undefined): Promise<void> {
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
    widget.updateSnapshot({
      heading: t('TODAY'),
      actionLabel: data.actionLabel || (data.action === 'rest' ? t('Rest') : t('Train')),
      sessionTitle:
        planned?.title ?? (data.action === 'rest' ? t('Recovery') : t('No planned workout')),
      metaLine: meta,
    });
  } catch {
    // Widget native target missing until rebuild — ignore.
  }
}
