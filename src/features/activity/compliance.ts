import { t } from '@/src/i18n';
import { instantDateKey, localDateKey } from '@/src/lib/date';

import { isPlannedNote } from './plannedNote';
import type { ActivityListItem, PlannedListItem } from './types';

export type ComplianceMark = 'done' | 'modified' | 'missed' | 'skipped' | 'none';

export type ComplianceBadge = {
  mark: ComplianceMark;
  /** Short glyph for list rows */
  glyph: string;
  /** Accessible label */
  label: string;
  /** Tailwind text color class */
  colorClass: string;
};

const BADGE: Record<ComplianceMark, ComplianceBadge> = {
  done: {
    mark: 'done',
    glyph: '✓',
    label: t('Done as planned'),
    colorClass: 'text-success',
  },
  modified: {
    mark: 'modified',
    glyph: '~',
    label: t('Modified vs plan'),
    colorClass: 'text-modify',
  },
  missed: {
    mark: 'missed',
    glyph: '–',
    label: t('Missed planned session'),
    colorClass: 'text-text-muted',
  },
  skipped: {
    mark: 'skipped',
    glyph: '–',
    label: t('Skipped'),
    colorClass: 'text-text-muted',
  },
  none: {
    mark: 'none',
    glyph: '',
    label: '',
    colorClass: 'text-text-muted',
  },
};

function normalizeType(type: string | null | undefined): string {
  return (type ?? '').trim().toLowerCase();
}

/** Duration within 25% of the plan, or unknown → done; outside that band → modified. */
function durationQuality(
  activity: ActivityListItem,
  planned: PlannedListItem,
): 'done' | 'modified' {
  const aDur = activity.durationSec;
  const pDur = planned.durationSec;
  if (aDur == null || pDur == null || pDur <= 0) return 'done';
  const ratio = aDur / pDur;
  return ratio >= 0.75 && ratio <= 1.25 ? 'done' : 'modified';
}

/** Heuristic: same local day + matching sport type. Null when they don't belong together. */
function pairQuality(
  activity: ActivityListItem,
  planned: PlannedListItem,
  timeZone?: string | null,
): 'done' | 'modified' | null {
  const aKey = instantDateKey(activity.date, timeZone);
  const pKey = localDateKey(planned.date);
  if (!aKey || !pKey || aKey !== pKey) return null;
  if (normalizeType(activity.type) !== normalizeType(planned.type)) return null;
  return durationQuality(activity, planned);
}

export type ComplianceIndex = {
  /** activity id → mark for recent/completed rows */
  forActivity: Map<string, ComplianceMark>;
  /** planned id → mark for upcoming/past-planned rows */
  forPlanned: Map<string, ComplianceMark>;
};

/**
 * Pair completed workouts with planned ones: by the server's link, else by day and type.
 * A guess uses each activity and planned row at most once (greedy by date order).
 * What the athlete or the server already settled wins over the guess from the day, also that an
 * activity belongs to no planned workout.
 */
export function buildComplianceIndex(
  activities: ActivityListItem[] | undefined,
  planned: PlannedListItem[] | undefined,
  now = new Date(),
  timeZone?: string | null,
): ComplianceIndex {
  const forActivity = new Map<string, ComplianceMark>();
  const forPlanned = new Map<string, ComplianceMark>();

  const acts = [...(activities ?? [])].sort((a, b) =>
    String(a.date ?? '').localeCompare(String(b.date ?? '')),
  );
  const plans: PlannedListItem[] = [];
  for (const p of planned ?? []) {
    if (isPlannedNote(p)) continue;
    if (p.completionStatus === 'SKIPPED') forPlanned.set(p.id, 'skipped');
    else plans.push(p);
  }
  const openActs: ActivityListItem[] = [];
  for (const activity of acts) {
    if (!activity.plannedWorkoutId) {
      if (!activity.plannedMatchDisabled) openActs.push(activity);
      continue;
    }
    const linked = plans.find((p) => p.id === activity.plannedWorkoutId);
    if (!linked) continue;
    const quality = durationQuality(activity, linked);
    forActivity.set(activity.id, quality);
    if (!forPlanned.has(linked.id)) forPlanned.set(linked.id, quality);
  }

  // A recording most likely belongs to the session that is already completed.
  const isCompleted = (p: PlannedListItem) => p.completionStatus === 'COMPLETED';
  for (const candidates of [plans.filter(isCompleted), plans.filter((p) => !isCompleted(p))]) {
    for (const quality of ['done', 'modified'] as const) {
      for (const activity of openActs) {
        if (forActivity.has(activity.id)) continue;
        const match = candidates.find(
          (p) =>
            !p.isDoneElsewhere &&
            !forPlanned.has(p.id) &&
            pairQuality(activity, p, timeZone) === quality,
        );
        if (!match) continue;
        forActivity.set(activity.id, quality);
        forPlanned.set(match.id, quality);
      }
    }
  }

  const todayKey = instantDateKey(now, timeZone)!;
  for (const p of plans) {
    if (forPlanned.has(p.id)) continue;
    if (p.completionStatus === 'COMPLETED') {
      forPlanned.set(p.id, 'done');
      continue;
    }
    const key = localDateKey(p.date);
    if (!key) continue;
    // Past planned with no paired activity → missed.
    if (key < todayKey) {
      forPlanned.set(p.id, 'missed');
    }
  }

  return { forActivity, forPlanned };
}

export function complianceBadge(mark: ComplianceMark | undefined): ComplianceBadge {
  return BADGE[mark ?? 'none'];
}
