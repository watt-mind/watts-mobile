import { dateKeysInRange, localDateFromYmd, localDateKey } from '@/src/lib/date';
import { formatTimeInZone } from '@/src/lib/zonedTime';

import type {
  GroceryItemView,
  NutritionPlanApi,
  NutritionPlanDayView,
  NutritionPlanMealApi,
  NutritionPlanMealView,
  NutritionPlanWindowView,
} from './types';
import { dateLocale, t, tTerm } from '@/src/i18n';

/** True when the plan meal has a catalog/selection payload (not just an empty fueling window). */
export function mealHasSelection(meal: NutritionPlanMealApi): boolean {
  const json = meal.mealJson;
  if (!json || typeof json !== 'object') return false;
  const o = json as Record<string, unknown>;
  if (typeof o.title === 'string' && o.title.trim()) return true;
  if (typeof o.name === 'string' && o.name.trim()) return true;
  if (Array.isArray(o.ingredients) && o.ingredients.length > 0) return true;
  return false;
}

function mealTitle(meal: NutritionPlanMealApi): string {
  const json = meal.mealJson;
  if (json && typeof json === 'object') {
    const o = json as Record<string, unknown>;
    if (typeof o.title === 'string' && o.title.trim()) return o.title.trim();
    if (typeof o.name === 'string' && o.name.trim()) return o.name.trim();
  }
  return meal.windowType ? String(meal.windowType).replace(/_/g, ' ') : t('Meal');
}

function asNumber(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}

function isoOrNull(value: unknown): string | null {
  if (!value) return null;
  const d = new Date(value as string | Date);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** The athlete's timezone, which the plan was made for. The phone's when it is not known. */
type PlanTimeZone = string | null | undefined;

function scheduledLabelFrom(value: unknown, timeZone: PlanTimeZone): string | null {
  return value ? formatTimeInZone(value as string | Date, timeZone) : null;
}

function weekdayLabelForKey(dateKey: string): string {
  const date = localDateFromYmd(dateKey);
  return date.toLocaleDateString(dateLocale(), {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

function slugOf(name: string, separators: RegExp): string {
  return name
    .toLowerCase()
    .replace(separators, '-')
    .replace(/^-+|-+$/g, '');
}

const LATIN_CHARACTERS = /[\u0000-\u024F\u1E00-\u1EFF]+/g;

/** Every slot had this key before the letters of other scripts counted. */
function toFormerDailyBaseKey(name: string): string {
  return `DAILY_BASE:${slugOf(name, /[^a-z0-9]+/g) || 'slot'}`;
}

/** Same key as `dailyBaseWindowKey` in the server's `shared/window-keys.ts`. */
function toDailyBaseKey(name: string): string {
  const raw = name.trim();
  if (!raw) return 'DAILY_BASE';
  const normalized = raw.normalize('NFKC');
  const isLatin = !/\p{L}/u.test(normalized.replace(LATIN_CHARACTERS, ''));
  const slug =
    (isLatin && slugOf(raw, /[^a-z0-9]+/g)) ||
    slugOf(normalized, /(?:^\p{M}+|[^\p{L}\p{N}\p{M}]\p{M}*)+/gu);
  return `DAILY_BASE:${slug || 'slot'}`;
}

function slotNameFromWindow(window: Record<string, unknown>): string {
  const slot =
    (typeof window.slotName === 'string' && window.slotName) ||
    (typeof window.label === 'string' && window.label) ||
    '';
  if (slot) return slot;
  return String(window.type ?? '') === 'DAILY_BASE' ? t('Meal') : '';
}

/**
 * Stable per-day identity for a fueling window.
 *
 * The API stamps every window with a `windowKey`, because a day can hold more than one window of
 * the same type (two sessions produce two PRE_WORKOUT windows). Older payloads carry no key, in
 * which case the bare type addresses the first window of that type.
 */
export function resolveWindowKey(window: Record<string, unknown>): string {
  const explicit = typeof window.windowKey === 'string' ? window.windowKey.trim() : '';
  if (explicit) return explicit;

  const type = String(window.type ?? '');
  if (!type) return '';
  if (type === 'DAILY_BASE') return toDailyBaseKey(String(window.slotName || window.label || ''));
  return `${type}#1`;
}

/** Strips the per-day ordinal from a window key: `PRE_WORKOUT#2` -> `PRE_WORKOUT`. */
function baseWindowType(value: string): string {
  const hash = value.indexOf('#');
  return hash >= 0 ? value.slice(0, hash) : value;
}

function sessionIds(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((id): id is string => typeof id === 'string' && id.length > 0)
    : [];
}

/**
 * Window keys are positional, so removing a session hands its key to another one. A saved meal
 * also has to belong to a session of the window (`mealMatchesWindowSession` in the server's
 * `shared/window-keys.ts`). Meals without session ids belong to the only window of their type
 * that day, or else to the one that starts when they were scheduled.
 */
function matchesSession(
  meal: NutritionPlanMealApi,
  window: Record<string, unknown>,
  dayWindows: Record<string, unknown>[],
): boolean {
  const ids = Array.isArray(window.plannedWorkoutIds)
    ? sessionIds(window.plannedWorkoutIds)
    : sessionIds([window.plannedWorkoutId]);
  if (ids.length === 0) return true;

  const target = meal.targetJson as { plannedWorkoutIds?: unknown } | null | undefined;
  const savedIds = sessionIds(target?.plannedWorkoutIds);
  if (savedIds.length > 0) return savedIds.some((id) => ids.includes(id));

  if (dayWindows.filter((other) => other.type === window.type).length === 1) return true;

  const scheduledAt = isoOrNull(meal.scheduledAt);
  return scheduledAt != null && scheduledAt === isoOrNull(window.startTime);
}

/**
 * Whether a meal was saved for this slot under its former key (`isMealOfFormerSlotKey` in the
 * server's `shared/window-keys.ts`). Slots of a day could share that key, numbered from `#2` up:
 * then the time tells which of them it was.
 */
function hasFormerSlotKey(
  meal: NutritionPlanMealApi,
  window: Record<string, unknown>,
  dayWindows: Record<string, unknown>[],
): boolean {
  if (window.type !== 'DAILY_BASE') return false;
  const nameOf = (slot: Record<string, unknown>) => String(slot.slotName || slot.label || '');
  const formerKey = toFormerDailyBaseKey(nameOf(window));
  if (toDailyBaseKey(nameOf(window)) === formerKey) return false;

  const mealKey = String(meal.windowType ?? '');
  if (baseWindowType(mealKey) !== formerKey) return false;
  const scheduledAt = isoOrNull(meal.scheduledAt);
  if (scheduledAt != null && scheduledAt === isoOrNull(window.startTime)) return true;

  const sharing = dayWindows.filter(
    (other) => other.type === 'DAILY_BASE' && toFormerDailyBaseKey(nameOf(other)) === formerKey,
  );
  return mealKey === formerKey && sharing.length === 1;
}

/** Match a plan meal row to a fueling-plan window (web WeeklyPlanDashboard parity). */
export function matchesMealToWindow(
  meal: NutritionPlanMealApi,
  window: Record<string, unknown>,
  dayWindows: Record<string, unknown>[] = [window],
): boolean {
  const windowType = String(window.type ?? '');
  const mealType = String(meal.windowType ?? '');
  if (!windowType || !mealType) return false;
  if (!matchesSession(meal, window, dayWindows)) return false;

  const key = resolveWindowKey(window);
  if (mealType === key) return true;

  // Meals locked before windows had stable keys stored the bare type. Those can only have referred
  // to the first window of that type on the day, so match them there and nowhere else.
  if (mealType === windowType && key === `${windowType}#1`) return true;

  return hasFormerSlotKey(meal, window, dayWindows);
}

function windowOrder(type: string): number {
  const normalized = baseWindowType(String(type || '')).toUpperCase();
  if (normalized.startsWith('DAILY_BASE')) return 10;
  if (normalized === 'PRE_WORKOUT') return 20;
  if (normalized === 'INTRA_WORKOUT') return 30;
  if (normalized === 'POST_WORKOUT') return 40;
  if (normalized === 'REFILL') return 50;
  return 60;
}

function startTimeMs(window: NutritionPlanWindowView): number {
  if (!window.startTime) return Number.MAX_SAFE_INTEGER;
  const parsed = Date.parse(window.startTime);
  return Number.isFinite(parsed) ? parsed : Number.MAX_SAFE_INTEGER;
}

/**
 * Orders a day the way it is eaten. Ordering by type instead rendered a two-session day as
 * meals, then every pre-workout, then every intra — which reads nothing like the actual day.
 */
function compareWindows(a: NutritionPlanWindowView, b: NutritionPlanWindowView): number {
  const byTime = startTimeMs(a) - startTimeMs(b);
  if (byTime !== 0) return byTime;
  return windowOrder(a.windowType) - windowOrder(b.windowType);
}

function humanizeWindowTypeLabel(type: string, slotName?: string | null): string {
  if (slotName?.trim()) return tTerm(slotName.trim());
  if (type.startsWith('DAILY_BASE:')) {
    return tTerm(
      type
        .slice('DAILY_BASE:'.length)
        .replace(/-/g, ' ')
        .replace(/\b\w/g, (c) => c.toUpperCase()),
    );
  }
  return tTerm(
    type
      .replace(/_/g, ' ')
      .toLowerCase()
      .replace(/\b\w/g, (c) => c.toUpperCase()),
  );
}

function targetsFromMeal(meal: NutritionPlanMealApi): {
  carbs: number;
  protein: number;
  kcal: number;
} {
  const target =
    meal.targetJson && typeof meal.targetJson === 'object'
      ? (meal.targetJson as Record<string, unknown>)
      : {};
  const mealJson =
    meal.mealJson && typeof meal.mealJson === 'object'
      ? (meal.mealJson as Record<string, unknown>)
      : {};
  const totals =
    mealJson.totals && typeof mealJson.totals === 'object'
      ? (mealJson.totals as Record<string, unknown>)
      : {};
  return {
    carbs: asNumber(target.carbs ?? totals.carbs),
    protein: asNumber(target.protein ?? totals.protein),
    kcal: asNumber(target.kcal ?? totals.kcal ?? totals.calories),
  };
}

function mealViewFromApi(
  meal: NutritionPlanMealApi,
  dateKey: string,
  timeZone: PlanTimeZone,
): NutritionPlanMealView | null {
  if (!meal?.id || !mealHasSelection(meal)) return null;
  return {
    id: meal.id,
    dateKey,
    windowType: meal.windowType ? String(meal.windowType) : 'MEAL',
    status: meal.status ? String(meal.status) : 'PLANNED',
    title: mealTitle(meal),
    scheduledLabel: scheduledLabelFrom(meal.scheduledAt, timeZone),
    mealPayload: meal.mealJson ?? undefined,
    namesExcludedFood: Boolean(
      (meal.mealJson as { namesExcludedFood?: unknown }).namesExcludedFood,
    ),
  };
}

function summaryDays(plan: NutritionPlanApi | null | undefined): unknown[] {
  const summary = plan?.summaryJson;
  if (!summary || typeof summary !== 'object') return [];
  const days = (summary as { days?: unknown }).days;
  return Array.isArray(days) ? days : [];
}

function windowsForDay(
  dateKey: string,
  dayMeals: NutritionPlanMealApi[],
  plan: NutritionPlanApi | null | undefined,
  timeZone: PlanTimeZone,
): NutritionPlanWindowView[] {
  const daySummary = summaryDays(plan).find(
    (d) =>
      d &&
      typeof d === 'object' &&
      String((d as { date?: unknown }).date ?? '').slice(0, 10) === dateKey,
  ) as { fuelingPlan?: { windows?: unknown } } | undefined;

  const summaryWindowsRaw = daySummary?.fuelingPlan?.windows;
  const rawWindows = Array.isArray(summaryWindowsRaw)
    ? summaryWindowsRaw.filter(
        (raw): raw is Record<string, unknown> => raw != null && typeof raw === 'object',
      )
    : [];
  const assigned = new Set<NutritionPlanMealApi>();
  const summaryWindows = rawWindows.map((window, index): NutritionPlanWindowView => {
    const type = String(window.type ?? 'MEAL');
    const slotName = slotNameFromWindow(window) || null;
    // Windows can share a key, for example two slots of the same name. A meal is eaten once.
    const matching = dayMeals.find(
      (meal) => !assigned.has(meal) && matchesMealToWindow(meal, window, rawWindows),
    );
    if (matching) assigned.add(matching);
    const fromMeal = matching ? targetsFromMeal(matching) : null;
    const targets = {
      carbs: fromMeal?.carbs || asNumber(window.targetCarbs),
      protein: fromMeal?.protein || asNumber(window.targetProtein),
      kcal: fromMeal?.kcal || asNumber(window.targetKcal),
    };
    const label =
      (typeof window.label === 'string' && window.label.trim()) ||
      humanizeWindowTypeLabel(type, slotName);
    const windowKey = resolveWindowKey(window) || `${type}#${index + 1}`;
    const startTime =
      typeof window.startTime === 'string' && window.startTime.trim() ? window.startTime : null;
    return {
      key: `${dateKey}:${windowKey}`,
      windowType: baseWindowType(type),
      windowKey,
      label,
      slotName,
      startTime,
      scheduledLabel:
        scheduledLabelFrom(matching?.scheduledAt, timeZone) ??
        scheduledLabelFrom(window.startTime, timeZone),
      targetCarbs: Math.round(targets.carbs),
      targetProtein: Math.round(targets.protein),
      targetKcal: Math.round(targets.kcal),
      meal: matching ? mealViewFromApi(matching, dateKey, timeZone) : null,
    };
  });

  const windowFromMeal = (meal: NutritionPlanMealApi, index: number): NutritionPlanWindowView => {
    const type = String(meal.windowType ?? 'MEAL');
    const slotName = type.startsWith('DAILY_BASE:')
      ? baseWindowType(type).slice('DAILY_BASE:'.length).replace(/-/g, ' ')
      : null;
    const targets = targetsFromMeal(meal);
    return {
      key: `${dateKey}:meal:${meal.id ?? index}`,
      windowType: baseWindowType(type),
      windowKey: type,
      label: humanizeWindowTypeLabel(baseWindowType(type), slotName),
      slotName,
      startTime: isoOrNull(meal.scheduledAt),
      scheduledLabel: scheduledLabelFrom(meal.scheduledAt, timeZone),
      targetCarbs: Math.round(targets.carbs),
      targetProtein: Math.round(targets.protein),
      targetKcal: Math.round(targets.kcal),
      meal: mealViewFromApi(meal, dateKey, timeZone),
    };
  };

  if (summaryWindows.length === 0) return dayMeals.map(windowFromMeal).sort(compareWindows);

  // Compared with the raw windows: only those carry the sessions they belong to.
  const unmatched = dayMeals.filter(
    (meal) =>
      mealHasSelection(meal) &&
      !rawWindows.some((window) => matchesMealToWindow(meal, window, rawWindows)),
  );
  return [...summaryWindows, ...unmatched.map(windowFromMeal)].sort(compareWindows);
}

type DayFuelingPlan = {
  windows?: unknown;
  workouts?: unknown;
  dailyTotals?: { workoutCalories?: unknown } | null;
};

function titlesOf(rows: unknown, field: string): string[] {
  if (!Array.isArray(rows)) return [];
  const titles = rows.map((row) => (row as Record<string, unknown> | null)?.[field]);
  return [
    ...new Set(titles.filter((title): title is string => !!title && typeof title === 'string')),
  ];
}

/** The day's workouts, "Rest day" when its fueling plan has none, null without a fueling plan. */
function trainingLabel(plan: DayFuelingPlan | null | undefined): string | null {
  if (!plan) return null;
  const windows = (Array.isArray(plan.windows) ? plan.windows : []).filter((window) =>
    /_WORKOUT$/.test(String((window as { type?: unknown } | null)?.type ?? '')),
  );
  const sources = [
    titlesOf(plan.workouts, 'title'),
    titlesOf(plan.dailyTotals?.workoutCalories, 'title'),
    titlesOf(windows, 'workoutTitle'),
  ];
  const titles = sources.find((list) => list.length > 0);
  if (titles) return titles.join(' · ');
  const trains = [plan.workouts, plan.dailyTotals?.workoutCalories, windows].some(
    (rows) => Array.isArray(rows) && rows.length > 0,
  );
  return trains ? t('Workout') : t('Rest day');
}

function toDayView(
  dateKey: string,
  dayMeals: NutritionPlanMealApi[],
  plan: NutritionPlanApi | null | undefined,
  timeZone: PlanTimeZone,
): NutritionPlanDayView {
  const windows = windowsForDay(dateKey, dayMeals, plan, timeZone);
  const meals = windows.map((w) => w.meal).filter((m): m is NutritionPlanMealView => Boolean(m));

  const daySummary = summaryDays(plan).find(
    (d) =>
      d &&
      typeof d === 'object' &&
      String((d as { date?: unknown }).date ?? '').slice(0, 10) === dateKey,
  ) as { fuelingPlan?: DayFuelingPlan; targets?: { carbs?: number } } | undefined;

  const targetCarbsTotal =
    typeof daySummary?.targets?.carbs === 'number' && daySummary.targets.carbs > 0
      ? Math.round(daySummary.targets.carbs)
      : windows.reduce((sum, w) => sum + (w.targetCarbs || 0), 0);

  const plannedCarbsTotal = windows
    .filter((w) => w.meal && w.meal.status !== 'SKIPPED')
    .reduce((sum, w) => sum + (w.targetCarbs || 0), 0);

  return {
    dateKey,
    weekdayLabel: weekdayLabelForKey(dateKey),
    windows,
    meals,
    plannedCount: meals.filter((x) => x.status === 'PLANNED').length,
    doneCount: meals.filter((x) => x.status === 'DONE').length,
    skippedCount: meals.filter((x) => x.status === 'SKIPPED').length,
    targetCarbsTotal,
    plannedCarbsTotal,
    trainingLabel: trainingLabel(daySummary?.fuelingPlan),
  };
}

/**
 * Group fueling windows (and their locked meals) by day. When `range` is provided,
 * emit every day in the week so empty fueling stays visible.
 */
export function mapNutritionPlanDays(
  plan: NutritionPlanApi | null | undefined,
  range?: { start: string; end: string },
  timeZone?: PlanTimeZone,
): NutritionPlanDayView[] {
  const apiMeals = plan?.meals ?? [];
  const byDay = new Map<string, NutritionPlanMealApi[]>();
  for (const meal of apiMeals) {
    const dateKey = localDateKey(meal.date ?? meal.scheduledAt);
    if (!dateKey) continue;
    const list = byDay.get(dateKey) ?? [];
    list.push(meal);
    byDay.set(dateKey, list);
  }

  if (range?.start && range?.end) {
    return dateKeysInRange(range.start, range.end).map((dateKey) =>
      toDayView(dateKey, byDay.get(dateKey) ?? [], plan, timeZone),
    );
  }

  // Without an explicit range, only surface days that already have a locked meal
  // (week list empty-state parity). Empty windows need a date range to appear.
  return [...byDay.keys()]
    .sort()
    .map((dateKey) => toDayView(dateKey, byDay.get(dateKey) ?? [], plan, timeZone))
    .filter((day) => day.meals.length > 0);
}

export function weekHasSelectedMeals(days: NutritionPlanDayView[]): boolean {
  return days.some((day) => day.meals.length > 0);
}

export function mapGroceryItems(json: unknown): GroceryItemView[] {
  if (!json || typeof json !== 'object') return [];
  const items = (json as { items?: unknown }).items;
  if (!Array.isArray(items)) return [];
  return items
    .map((row): GroceryItemView | null => {
      if (!row || typeof row !== 'object') return null;
      const r = row as Record<string, unknown>;
      const ingredient = typeof r.ingredient === 'string' ? r.ingredient : null;
      if (!ingredient) return null;
      const sources = Array.isArray(r.sourceMeals)
        ? r.sourceMeals
            .map((s) => {
              if (!s || typeof s !== 'object') return null;
              const o = s as { date?: string; title?: string };
              const dateKey = localDateKey(o.date);
              const day = dateKey ? weekdayLabelForKey(dateKey) : null;
              return [day, o.title].filter(Boolean).join(' · ') || null;
            })
            .filter((x): x is string => Boolean(x))
        : [];
      return {
        ingredient,
        quantity: typeof r.quantity === 'number' && Number.isFinite(r.quantity) ? r.quantity : null,
        writtenQuantities: Array.isArray(r.writtenQuantities)
          ? r.writtenQuantities.filter((v): v is string => typeof v === 'string' && !!v.trim())
          : [],
        unit: typeof r.unit === 'string' ? r.unit : null,
        category: typeof r.category === 'string' ? r.category : null,
        sourceLabels: sources,
      };
    })
    .filter((x): x is GroceryItemView => Boolean(x));
}
