import { t } from '@/src/i18n';

export type StarterPrompt = {
  id: string;
  label: string;
  text: string;
};

/** Prefill/send text when Today’s “Discuss with Coach” opens an empty room. */
export const DISCUSS_TODAY_PROMPT = t(
  'Can we discuss today’s recommendation? I’m considering modifying or resting — what do you think?',
);

/** Prefill/send text when planned/activity detail opens Coach. */
export const DISCUSS_SESSION_PROMPT = t('Can we discuss this session? What should I focus on?');

/** Brand-aligned empty-state prompts for the Coach tab. */
export const COACH_STARTER_PROMPTS: StarterPrompt[] = [
  {
    id: 'why-recommendation',
    label: t('Why this recommendation?'),
    text: t('Why is this today’s recommendation, and what should I focus on?'),
  },
  {
    id: 'sore-adjust',
    label: t('Adjust if I’m sore'),
    text: t('How should I adjust today if I’m feeling sore or under-recovered?'),
  },
  {
    id: 'session-intent',
    label: t('Session intent'),
    text: t('What’s the intent of today’s planned session in plain language?'),
  },
  {
    id: 'recovery-focus',
    label: t('Recovery focus'),
    text: t('Given my recent recovery notes, what should I watch for today?'),
  },
];
