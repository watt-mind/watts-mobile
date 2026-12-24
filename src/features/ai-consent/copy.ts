import { t } from '@/src/i18n';

export const AI_PROVIDER_NAME = 'Google Gemini';

export const AI_CONSENT_TITLE = t('Your data and AI');

export const AI_CONSENT_SUMMARY = t(
  'Coach Watts uses {provider}, an AI service run by Google, to write your coaching. To do that, we send it personal data from your account.',
  { provider: AI_PROVIDER_NAME },
);

export const AI_SHARED_DATA = [
  t('Workouts and training history'),
  t('Health data such as sleep, heart rate, HRV and weight'),
  t('Check-ins, notes and recovery events'),
  t('Meals and nutrition'),
  t('Goals, plans and profile details'),
  t('Coach chat messages, photos you attach and voice dictation'),
] as const;

export const AI_CONSENT_PURPOSE = t(
  'It is used only to create your recommendations, analyses, plans and chat replies.',
);
