import { safeDecode } from '@/src/lib/safeDecode';

/**
 * In-app Expo Router hrefs.
 * External deep-link paths (`/activities`, `/planned/:id`) stay stable; only
 * the resolved Expo Router targets live here.
 *
 * Multi-entry destinations (opened from more than one tab / inbox / push) live
 * on the root `(app)` stack so Back returns to the screen that opened them
 * (issues 065–068). Tab-local Settings chrome stays under More.
 */

export const APP_HREFS = {
  today: '/(app)/(tabs)/today',
  plan: '/(app)/(tabs)/plan',
  planCreate: '/(app)/plan/create',
  planBlocks: '/(app)/plan/blocks',
  planGrocery: '/(app)/plan/grocery',
  log: '/(app)/(tabs)/log',
  coach: '/(app)/(tabs)/coach',
  more: '/(app)/(tabs)/more',
  activityList: '/(app)/activity',
  activityDetail: (id: string) => `/(app)/activity/${encodeURIComponent(id)}` as const,
  plannedDetail: (id: string) => `/(app)/planned/${encodeURIComponent(id)}` as const,
  upcoming: '/(app)/upcoming',
  eventsList: '/(app)/events',
  eventsNew: '/(app)/events/new',
  eventDetail: (id: string) => `/(app)/events/${encodeURIComponent(id)}` as const,
  goalsList: '/(app)/goals',
  goalsNew: '/(app)/goals/new',
  goalDetail: (id: string) => `/(app)/goals/${encodeURIComponent(id)}` as const,
  athlete: '/(app)/athlete',
  /** Multi-entry: Today name sheet + More — root stack so Back returns to opener. */
  invite: '/(app)/invite',
  notifications: '/(app)/(tabs)/more/notifications',
  settings: '/(app)/(tabs)/more/settings',
  settingsNotifications: '/(app)/(tabs)/more/settings/notifications',
  settingsHealth: '/(app)/health-sync',
  settingsConnectedApps: '/(app)/connected-apps',
  settingsSubscription: '/(app)/(tabs)/more/settings/subscription',
  /** Contextual upgrade sheet — root stack so Back returns to the blocked screen. */
  paywall: '/(app)/paywall',
  paywallForQuota: (feature: string, source = 'quota') => paywallHref({ feature, source }),
  settingsUnits: '/(app)/(tabs)/more/settings/units',
  settingsLog: '/(app)/(tabs)/more/settings/log',
  settingsNutrition: '/(app)/(tabs)/more/settings/nutrition',
  settingsSports: '/(app)/sports',
  settingsCoach: '/(app)/(tabs)/more/settings/coach',
  sportProfile: (id: string) => `/(app)/sports/${encodeURIComponent(id)}` as const,
  healthHistory: '/(app)/health-history',
  healthWorkouts: '/(app)/health-workouts',
  dailyCheckin: '/(app)/daily-checkin',
  recoveryEvent: '/(app)/recovery-event',
  recoveryHistory: '/(app)/recovery-history',
  recoveryEventEdit: (id: string) => `/(app)/recovery-event?id=${encodeURIComponent(id)}` as const,
} as const;

/**
 * Query params the paywall screen actually reads (see `useLocalSearchParams` in
 * `app/(app)/paywall.tsx`) — single source of truth so deep links and in-app
 * navigation agree on which params survive.
 */
export const PAYWALL_QUERY_KEYS = ['feature', 'source', 'tier'] as const;
export type PaywallQueryKey = (typeof PAYWALL_QUERY_KEYS)[number];

/** Build a paywall href, keeping only the allowlisted query keys present in `params`. */
export function paywallHref(params: Partial<Record<PaywallQueryKey, string>>): string {
  const query = PAYWALL_QUERY_KEYS.filter((key) => params[key])
    .map((key) => `${key}=${encodeURIComponent(params[key]!)}`)
    .join('&');
  return query ? `${APP_HREFS.paywall}?${query}` : APP_HREFS.paywall;
}

/** One-shot Log → photo-meal intent. Always include a unique `t` so relaunches are not deduped. */
export function logCameraHref(nonce: string = String(Date.now())): string {
  return `${APP_HREFS.log}?action=camera&t=${encodeURIComponent(nonce)}`;
}

/** Rewrite legacy tab-nested hrefs still present in push payloads / pending returns. */
export function migrateLegacyAppHref(href: string): string {
  if (!href.startsWith('/(app)')) return href;

  const rules: [RegExp, string | ((m: RegExpMatchArray) => string)][] = [
    // Today-tab nesting (049) → root multi-entry stack (065–068)
    [
      /^\/\(app\)\/\(tabs\)\/today\/activity\/([^/?#]+)/,
      (m) => APP_HREFS.activityDetail(safeDecode(m[1]!)),
    ],
    [/^\/\(app\)\/\(tabs\)\/today\/activity\/?$/, APP_HREFS.activityList],
    [
      /^\/\(app\)\/\(tabs\)\/today\/planned\/([^/?#]+)/,
      (m) => APP_HREFS.plannedDetail(safeDecode(m[1]!)),
    ],
    [/^\/\(app\)\/\(tabs\)\/today\/upcoming\/?$/, APP_HREFS.upcoming],
    [
      /^\/\(app\)\/\(tabs\)\/today\/events\/([^/?#]+)/,
      (m) => APP_HREFS.eventDetail(safeDecode(m[1]!)),
    ],
    [/^\/\(app\)\/\(tabs\)\/today\/events\/?$/, APP_HREFS.eventsList],
    [
      /^\/\(app\)\/\(tabs\)\/more\/goals\/([^/?#]+)/,
      (m) => APP_HREFS.goalDetail(safeDecode(m[1]!)),
    ],
    [/^\/\(app\)\/\(tabs\)\/more\/goals\/?$/, APP_HREFS.goalsList],
    [/^\/\(app\)\/\(tabs\)\/more\/athlete\/?$/, APP_HREFS.athlete],
    [/^\/\(app\)\/\(tabs\)\/more\/invite\/?$/, APP_HREFS.invite],
    [/^\/\(app\)\/\(tabs\)\/more\/settings\/health\/?$/, APP_HREFS.settingsHealth],
    [/^\/\(app\)\/\(tabs\)\/more\/settings\/health-history\/?$/, APP_HREFS.healthHistory],
    [/^\/\(app\)\/\(tabs\)\/more\/settings\/health-workouts\/?$/, APP_HREFS.healthWorkouts],
    [/^\/\(app\)\/\(tabs\)\/more\/settings\/connected-apps\/?$/, APP_HREFS.settingsConnectedApps],
    [/^\/\(app\)\/\(tabs\)\/more\/settings\/sports\/?$/, APP_HREFS.settingsSports],
    [
      /^\/\(app\)\/\(tabs\)\/more\/sports\/([^/?#]+)/,
      (m) => APP_HREFS.sportProfile(safeDecode(m[1]!)),
    ],
    // Older flat settings aliases
    [/^\/\(app\)\/settings\/notifications\/?$/, APP_HREFS.settingsNotifications],
    [/^\/\(app\)\/settings\/health\/?$/, APP_HREFS.settingsHealth],
    [/^\/\(app\)\/settings\/connected-apps\/?$/, APP_HREFS.settingsConnectedApps],
    [/^\/\(app\)\/settings\/subscription\/?$/, APP_HREFS.settingsSubscription],
    [/^\/\(app\)\/settings\/units\/?$/, APP_HREFS.settingsUnits],
    [/^\/\(app\)\/settings\/log\/?$/, APP_HREFS.settingsLog],
    [/^\/\(app\)\/settings\/nutrition\/?$/, APP_HREFS.settingsNutrition],
    [/^\/\(app\)\/settings\/sports\/?$/, APP_HREFS.settingsSports],
    [/^\/\(app\)\/settings\/coach\/?$/, APP_HREFS.settingsCoach],
    [/^\/\(app\)\/settings\/?$/, APP_HREFS.settings],
    [/^\/\(app\)\/notifications\/?$/, APP_HREFS.notifications],
  ];

  for (const [re, dest] of rules) {
    const m = href.match(re);
    if (!m) continue;
    return typeof dest === 'function' ? dest(m) : dest;
  }
  return href;
}
