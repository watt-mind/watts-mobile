import type { SFSymbol } from 'expo-symbols';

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
  /** SF Symbol for iOS; emoji fallback elsewhere (mirrors web Lucide icons). */
  sf: SFSymbol;
  emoji: string;
  category: JourneyEventCategory;
  eventType: JourneyEventType;
};

export const JOURNEY_EVENT_OPTIONS: JourneyEventOption[] = [
  {
    id: 'illness',
    title: t('Illness / sick'),
    subtitle: t('Cold, fever, flu, feeling run down, or unexplained crash.'),
    sf: 'thermometer',
    emoji: '🌡️',
    category: 'FATIGUE',
    eventType: 'WELLNESS_CHECK',
  },
  {
    id: 'injury',
    title: t('Injury / pain'),
    subtitle: t('Pain, soreness, or something that may limit normal training.'),
    sf: 'cross.case.fill',
    emoji: '🩹',
    category: 'MUSCLE_PAIN',
    eventType: 'SYMPTOM',
  },
  {
    id: 'fatigue',
    title: t('Fatigue / heavy legs'),
    subtitle: t('Low energy, unusually hard effort, flat legs, or poor readiness.'),
    sf: 'battery.25percent',
    emoji: '🪫',
    category: 'FATIGUE',
    eventType: 'SYMPTOM',
  },
  {
    id: 'sleep',
    title: t('Poor sleep'),
    subtitle: t('Short sleep, frequent wakeups, restless night, or poor sleep quality.'),
    sf: 'moon.stars',
    emoji: '🌙',
    category: 'SLEEP',
    eventType: 'WELLNESS_CHECK',
  },
  {
    id: 'mood',
    title: t('Mood / stress'),
    subtitle: t('Stress, anxiety, emotional strain, or feeling mentally off.'),
    sf: 'cloud.bolt',
    emoji: '⛈️',
    category: 'MOOD',
    eventType: 'WELLNESS_CHECK',
  },
  {
    id: 'gi',
    title: t('GI issues'),
    subtitle: t('Nausea, bloating, stomach discomfort, or gut problems during training.'),
    sf: 'allergens',
    emoji: '🐚',
    category: 'GI_DISTRESS',
    eventType: 'SYMPTOM',
  },
  {
    id: 'cramping',
    title: t('Cramping'),
    subtitle: t('Muscle cramping, tightness, or spasms affecting performance.'),
    sf: 'bolt.fill',
    emoji: '⚡️',
    category: 'CRAMPING',
    eventType: 'SYMPTOM',
  },
  {
    id: 'dizziness',
    title: t('Dizziness'),
    subtitle: t('Lightheadedness, dizziness, or feeling unstable.'),
    sf: 'arrow.triangle.2.circlepath',
    emoji: '💫',
    category: 'DIZZINESS',
    eventType: 'SYMPTOM',
  },
  {
    id: 'hunger',
    title: t('Hunger / underfueled'),
    subtitle: t('Low energy from underfueling, hunger, or poor intake.'),
    sf: 'fork.knife',
    emoji: '🍽️',
    category: 'HUNGER',
    eventType: 'SYMPTOM',
  },
  {
    id: 'note',
    title: t('General recovery note'),
    subtitle: t('Anything unusual you want Coach Watts to remember or correlate.'),
    sf: 'square.and.pencil',
    emoji: '📝',
    category: 'FATIGUE',
    eventType: 'RECOVERY_NOTE',
  },
];

export const SEVERITY_PRESETS: {
  id: SeverityPresetId;
  label: string;
  value: number;
  description: string;
  sf: SFSymbol;
  emoji: string;
}[] = [
  {
    id: 'mild',
    label: t('Mild'),
    value: 3,
    description: t('Noticeable but manageable.'),
    sf: 'leaf',
    emoji: '🍃',
  },
  {
    id: 'moderate',
    label: t('Moderate'),
    value: 6,
    description: t('Clearly affecting recovery or training.'),
    sf: 'gauge.with.dots.needle.33percent',
    emoji: '📊',
  },
  {
    id: 'severe',
    label: t('Severe'),
    value: 9,
    description: t('Strong impact, likely explains major disruption.'),
    sf: 'exclamationmark.triangle',
    emoji: '⚠️',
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
