import type { IconName } from '@/src/components/AppIcon';
import type {
  JourneyEventCategory,
  JourneyEventOptionId,
  JourneyEventType,
  SeverityPresetId,
} from './types';
import { t } from '@/src/i18n';

/** Keep in sync with coach-wattz RecoveryContextSlideover journeyEventOptions. */
export type JourneyEventOption = {
  id: JourneyEventOptionId;
  title: string;
  subtitle: string;
  /** Same icon as on the web. */
  icon: IconName;
  category: JourneyEventCategory;
  eventType: JourneyEventType;
};

export const JOURNEY_EVENT_OPTIONS: JourneyEventOption[] = [
  {
    id: 'illness',
    title: t('Illness / sick'),
    subtitle: t('Cold, fever, flu, feeling run down, or unexplained crash.'),
    icon: 'thermometer',
    category: 'FATIGUE',
    eventType: 'WELLNESS_CHECK',
  },
  {
    id: 'injury',
    title: t('Injury / pain'),
    subtitle: t('Pain, soreness, or something that may limit normal training.'),
    icon: 'first-aid',
    category: 'MUSCLE_PAIN',
    eventType: 'SYMPTOM',
  },
  {
    id: 'fatigue',
    title: t('Fatigue / heavy legs'),
    subtitle: t('Low energy, unusually hard effort, flat legs, or poor readiness.'),
    icon: 'battery-low',
    category: 'FATIGUE',
    eventType: 'SYMPTOM',
  },
  {
    id: 'sleep',
    title: t('Poor sleep'),
    subtitle: t('Short sleep, frequent wakeups, restless night, or poor sleep quality.'),
    icon: 'moon-stars',
    category: 'SLEEP',
    eventType: 'WELLNESS_CHECK',
  },
  {
    id: 'mood',
    title: t('Mood / stress'),
    subtitle: t('Stress, anxiety, emotional strain, or feeling mentally off.'),
    icon: 'cloud-lightning',
    category: 'MOOD',
    eventType: 'WELLNESS_CHECK',
  },
  {
    id: 'gi',
    title: t('GI issues'),
    subtitle: t('Nausea, bloating, stomach discomfort, or gut problems during training.'),
    icon: 'flower',
    category: 'GI_DISTRESS',
    eventType: 'SYMPTOM',
  },
  {
    id: 'cramping',
    title: t('Cramping'),
    subtitle: t('Muscle cramping, tightness, or spasms affecting performance.'),
    icon: 'spiral',
    category: 'CRAMPING',
    eventType: 'SYMPTOM',
  },
  {
    id: 'dizziness',
    title: t('Dizziness'),
    subtitle: t('Lightheadedness, dizziness, or feeling unstable.'),
    icon: 'arrows-clockwise',
    category: 'DIZZINESS',
    eventType: 'SYMPTOM',
  },
  {
    id: 'hunger',
    title: t('Hunger / underfueled'),
    subtitle: t('Low energy from underfueling, hunger, or poor intake.'),
    icon: 'fork-knife',
    category: 'HUNGER',
    eventType: 'SYMPTOM',
  },
  {
    id: 'note',
    title: t('General recovery note'),
    subtitle: t('Anything unusual you want Coach Watts to remember or correlate.'),
    icon: 'note-pencil',
    category: 'FATIGUE',
    eventType: 'RECOVERY_NOTE',
  },
];

export const SEVERITY_PRESETS: {
  id: SeverityPresetId;
  label: string;
  value: number;
  description: string;
  icon: IconName;
}[] = [
  {
    id: 'mild',
    label: t('Mild'),
    value: 3,
    description: t('Noticeable but manageable.'),
    icon: 'leaf',
  },
  {
    id: 'moderate',
    label: t('Moderate'),
    value: 6,
    description: t('Clearly affecting recovery or training.'),
    icon: 'gauge',
  },
  {
    id: 'severe',
    label: t('Severe'),
    value: 9,
    description: t('Strong impact, likely explains major disruption.'),
    icon: 'warning',
  },
];

export const DESCRIPTION_MAX = 500;

export function optionById(id: JourneyEventOptionId): JourneyEventOption {
  const found = JOURNEY_EVENT_OPTIONS.find((o) => o.id === id);
  if (!found) return JOURNEY_EVENT_OPTIONS[0]!;
  return found;
}

export function findOptionForCategoryType(
  category: string | null | undefined,
  eventType: string | null | undefined,
): JourneyEventOption {
  const exact = JOURNEY_EVENT_OPTIONS.find(
    (o) => o.category === category && o.eventType === eventType,
  );
  if (exact) return exact;
  const byCategory = JOURNEY_EVENT_OPTIONS.find((o) => o.category === category);
  return byCategory ?? JOURNEY_EVENT_OPTIONS[0]!;
}

export function severityPresetFromValue(severity: number | null | undefined): SeverityPresetId {
  const value = severity ?? 6;
  if (value <= 4) return 'mild';
  if (value <= 7) return 'moderate';
  return 'severe';
}

export function severityValueFromPreset(id: SeverityPresetId): number {
  return SEVERITY_PRESETS.find((p) => p.id === id)?.value ?? 6;
}
