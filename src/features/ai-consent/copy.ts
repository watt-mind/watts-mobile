export const AI_PROVIDER_NAME = 'Google Gemini';

export const AI_CONSENT_TITLE = 'Your data and AI';

export const AI_CONSENT_SUMMARY = `Coach Watts uses ${AI_PROVIDER_NAME}, an AI service run by Google, to write your coaching. To do that, we send it personal data from your account.`;

export const AI_SHARED_DATA = [
  'Workouts and training history',
  'Health data such as sleep, heart rate, HRV and weight',
  'Check-ins, notes and recovery events',
  'Meals and nutrition',
  'Goals, plans and profile details',
  'Coach chat messages, photos you attach and voice dictation',
] as const;

export const AI_CONSENT_PURPOSE =
  'It is used only to create your recommendations, analyses, plans and chat replies.';
