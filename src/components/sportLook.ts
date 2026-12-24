import type { BADGE_PATHS, SPORT_PATHS } from '@/src/components/icons/paths';
import type { ThemeColors } from '@/src/theme/colors';

export type SportLook = {
  figure: keyof typeof SPORT_PATHS;
  tone: keyof ThemeColors['sports'];
  /** Tells an indoor or trail version from the plain sport. */
  badge?: keyof typeof BADGE_PATHS;
};

/**
 * Figures and tones follow the web app (`app/utils/activity-types.ts` in coach). The first match
 * wins, so the narrower word comes first.
 */
const LOOKS: [RegExp, SportLook][] = [
  [
    /virtual.?(ride|cycl)|indoor.?(ride|cycl|bik)/,
    { figure: 'bike', tone: 'ride', badge: 'indoor' },
  ],
  [/virtual.?run|treadmill/, { figure: 'run', tone: 'run', badge: 'indoor' }],
  [/mountain.?bik|\bmtb\b/, { figure: 'bike', tone: 'ride', badge: 'trail' }],
  [/trail/, { figure: 'run', tone: 'run', badge: 'trail' }],
  [/swim/, { figure: 'swim', tone: 'water' }],
  [/\brow|paddl|kayak|canoe/, { figure: 'row', tone: 'water' }],
  [/ride|bike|biking|cycl|gravel/, { figure: 'bike', tone: 'ride' }],
  [/run/, { figure: 'run', tone: 'run' }],
  [/strength|weight|gym|lift|crossfit/, { figure: 'strength', tone: 'strength' }],
  [/hik/, { figure: 'hike', tone: 'outdoor' }],
  [/walk|active.?recovery/, { figure: 'walk', tone: 'outdoor' }],
  [/\bski|ski$|snowboard/, { figure: 'ski', tone: 'outdoor' }],
  [/yoga|pilates|stretch|mobility|meditat/, { figure: 'mind', tone: 'mind' }],
  [/\brest\b|recover/, { figure: 'rest', tone: 'neutral' }],
];

const OTHER: SportLook = { figure: 'other', tone: 'neutral' };

export function sportLook(type: string | null | undefined): SportLook {
  const words = (type ?? '').toLowerCase();
  return LOOKS.find(([pattern]) => pattern.test(words))?.[1] ?? OTHER;
}
