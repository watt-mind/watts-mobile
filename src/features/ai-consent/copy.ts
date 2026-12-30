import { t } from '@/src/i18n';

export const AI_PROVIDER_NAME = 'Google Gemini, Microsoft Azure OpenAI';

export const AI_CONSENT_TITLE = t('Your data and AI');

export const AI_CONSENT_SUMMARY = t(
  'Coach Watts uses AI services run by Google and Microsoft to write your coaching: {provider}. To do that, we send them personal data from your account.',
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
  'It is used only to create your recommendations, analyses, plans and chat replies, and to check the quality of the replies. For that check, some chats are reviewed without your name with Claude, an AI service run by Anthropic.',
);
