import { localizeDecimal, t, tTerm } from '@/src/i18n';
import { instantDateKey, localDateYmd } from '@/src/lib/date';
import { parseDecimal } from '@/src/lib/parseDecimal';
import { formatTimeInZone, timeOnDay } from '@/src/lib/zonedTime';

import {
  EDIT_ITEM_INVALID_NUMBER,
  EDIT_ITEM_NEGATIVE,
  exceedsMealLimits,
  MEAL_LIMIT_ERROR,
} from './editNutritionItemForm';
import { MEAL_OPTIONS } from './types';
import type {
  ApiMealType,
  FuelingPlanAnalysis,
  FuelingPlanDailyTotals,
  FuelingPlanWindow,
  FuelingPlanWorkoutCalories,
  MacroExplainLabel,
  MealSlot,
  NextFuelingWindow,
  NutritionDayTotals,
  NutritionItemPayload,
  NutritionLoggedItem,
  NutritionQuickLogForm,
  NutritionUploadPayload,
} from './types';

const API_MEAL_TYPES: ApiMealType[] = ['breakfast', 'lunch', 'dinner', 'snacks'];

export function mealSlotToApiMealType(slot: MealSlot): ApiMealType {
  switch (slot) {
    case 'BREAKFAST':
      return 'breakfast';
    case 'LUNCH':
      return 'lunch';
    case 'DINNER':
      return 'dinner';
    case 'SNACK':
    case 'OTHER':
    default:
      return 'snacks';
  }
}

export function apiMealTypeToMealSlot(mealType: ApiMealType): MealSlot {
  switch (mealType) {
    case 'breakfast':
      return 'BREAKFAST';
    case 'lunch':
      return 'LUNCH';
    case 'dinner':
      return 'DINNER';
    case 'snacks':
      return 'SNACK';
  }
}

export function apiMealTypeLabel(mealType: ApiMealType): string {
  switch (mealType) {
    case 'breakfast':
      return t('Breakfast');
    case 'lunch':
      return t('Lunch');
    case 'dinner':
      return t('Dinner');
    case 'snacks':
      return t('Snack');
  }
}

export function mapLoggedItem(raw: unknown, mealType: ApiMealType): NutritionLoggedItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const name = typeof r.name === 'string' && r.name.trim() ? r.name.trim() : t('Untitled item');
  return {
    id: typeof r.id === 'string' && r.id.trim() ? r.id.trim() : null,
    name,
    calories: Math.round(asNumber(r.calories)),
    protein: roundMacro(asNumber(r.protein)),
    carbs: roundMacro(asNumber(r.carbs)),
    fat: roundMacro(asNumber(r.fat)),
    mealType,
    amount:
      r.amount != null && Number.isFinite(asNumber(r.amount)) ? asNumber(r.amount) : undefined,
    unit: typeof r.unit === 'string' && r.unit.trim() ? r.unit.trim() : undefined,
    waterMl: Math.max(0, Math.round(asNumber(r.water_ml ?? r.fluidMl ?? r.waterMl))),
    loggedAt:
      typeof r.logged_at === 'string' && r.logged_at.trim()
        ? r.logged_at.trim()
        : typeof r.loggedAt === 'string' && r.loggedAt.trim()
          ? r.loggedAt.trim()
          : null,
    stored: r,
  };
}

/** Water and the like: a volume without energy, so the volume is what counts. */
export function isPlainDrink(
  item: Pick<NutritionLoggedItem, 'waterMl' | 'calories' | 'carbs' | 'protein' | 'fat'>,
): boolean {
  return item.waterMl > 0 && !item.calories && !item.carbs && !item.protein && !item.fat;
}

/** The name to show: the server names quickly added water "Water". */
export function itemDisplayName(
  item: Pick<NutritionLoggedItem, 'name' | 'waterMl' | 'calories' | 'carbs' | 'protein' | 'fat'>,
): string {
  return isPlainDrink(item) ? tTerm(item.name) : item.name;
}

/** Flatten breakfast/lunch/dinner/snacks arrays from a nutrition day row. */
export function mapNutritionLoggedItems(row: Record<string, unknown>): NutritionLoggedItem[] {
  const items: NutritionLoggedItem[] = [];
  for (const mealType of API_MEAL_TYPES) {
    const bucket = row[mealType];
    if (!Array.isArray(bucket)) continue;
    for (const raw of bucket) {
      const item = mapLoggedItem(raw, mealType);
      if (item) items.push(item);
    }
  }
  return items;
}

/** The day with other items. Its totals can hold more than the items, so they change along. */
function withItems(day: NutritionDayTotals, items: NutritionLoggedItem[]): NutritionDayTotals {
  const total = (key: 'calories' | 'protein' | 'carbs' | 'fat') => {
    const sum = (list: NutritionLoggedItem[]) => list.reduce((n, item) => n + item[key], 0);
    return Math.max(0, roundMacro(day[key] + sum(items) - sum(day.items)));
  };
  const totals = {
    calories: Math.round(total('calories')),
    protein: total('protein'),
    carbs: total('carbs'),
    fat: total('fat'),
  };
  const water = (list: NutritionLoggedItem[]) => list.reduce((n, item) => n + item.waterMl, 0);
  const waterMl = Math.max(0, day.waterMl + water(items) - water(day.items));
  const isEmpty =
    items.length === 0 && waterMl === 0 && Object.values(totals).every((value) => value === 0);
  return { ...day, ...totals, waterMl, items, isEmpty };
}

/** Imported meals may share item IDs. */
export function removeItemFromDay(
  day: NutritionDayTotals,
  itemId: string,
  mealType?: ApiMealType,
): NutritionDayTotals {
  return withItems(
    day,
    day.items.filter(
      (item) => item.id !== itemId || (mealType != null && item.mealType !== mealType),
    ),
  );
}

/** The day after one of its items was edited, which may have moved it to another meal. */
export function replaceItemInDay(
  day: NutritionDayTotals,
  saved: NutritionLoggedItem,
): NutritionDayTotals {
  const items = day.items.map((item) => (item.id === saved.id ? saved : item));
  const order = (item: NutritionLoggedItem) => API_MEAL_TYPES.indexOf(item.mealType);
  return withItems(
    day,
    items.sort((a, b) => order(a) - order(b)),
  );
}

/** The day after something was logged. The answer to that lacks the targets, so they stay. */
export function withLoggedDay(
  day: NutritionDayTotals,
  { id, calories, protein, carbs, fat, waterMl, isEmpty, items }: NutritionDayTotals,
): NutritionDayTotals {
  return {
    ...day,
    totalsPending: false,
    id,
    calories,
    protein,
    carbs,
    fat,
    waterMl,
    isEmpty,
    items,
  };
}

export function emptyNutritionDay(date = localDateYmd()): NutritionDayTotals {
  return {
    id: null,
    date,
    calories: 0,
    protein: 0,
    carbs: 0,
    fat: 0,
    waterMl: 0,
    isEmpty: true,
    items: [],
    notes: null,
    caloriesGoal: null,
    proteinGoal: null,
    carbsGoal: null,
    fatGoal: null,
    fluidGoalMl: null,
    hasGoals: false,
    fuelState: null,
    fuelingPlan: null,
  };
}

function asNumber(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}

function asGoal(value: unknown): number | null {
  const n = asNumber(value);
  return n > 0 ? n : null;
}

function planDailyTotals(plan: unknown): Record<string, unknown> | null {
  if (!plan || typeof plan !== 'object') return null;
  const totals = (plan as Record<string, unknown>).dailyTotals;
  if (!totals || typeof totals !== 'object') return null;
  return totals as Record<string, unknown>;
}

/** One way to write a drink volume: millilitres below a litre, litres from there. */
export function formatFluid(ml: number): string {
  const rounded = Math.round(ml);
  return rounded < 1000
    ? t('{rounded} ml', { rounded })
    : t('{rounded} L', { rounded: Number((rounded / 1000).toFixed(2)) });
}

/** Daily fluid target lives inside the row's fuelingPlan JSON (dailyTotals.fluid, ml). */
function fluidGoalFromPlan(plan: unknown): number | null {
  return asGoal(planDailyTotals(plan)?.fluid);
}

function fuelStateFromPlan(plan: unknown): 1 | 2 | 3 | null {
  const n = asNumber(planDailyTotals(plan)?.fuelState);
  return n === 1 || n === 2 || n === 3 ? n : null;
}

function asOptionalNumber(value: unknown): number | null {
  if (value == null || value === '') return null;
  const n = asNumber(value);
  return Number.isFinite(n) ? n : null;
}

function mapWorkoutCalories(raw: unknown): FuelingPlanWorkoutCalories[] {
  if (!Array.isArray(raw)) return [];
  const out: FuelingPlanWorkoutCalories[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const w = item as Record<string, unknown>;
    const calories = asNumber(w.calories);
    if (!(calories > 0)) continue;
    out.push({
      title: typeof w.title === 'string' && w.title.trim() ? w.title.trim() : t('Training Demand'),
      calories,
      sourceType: w.sourceType === 'actual' ? 'actual' : 'estimated',
    });
  }
  return out;
}

function mapPlanWindows(raw: unknown): FuelingPlanWindow[] {
  if (!Array.isArray(raw)) return [];
  const out: FuelingPlanWindow[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const w = item as Record<string, unknown>;
    out.push({
      type: String(w.type ?? ''),
      slotName: typeof w.slotName === 'string' ? w.slotName : undefined,
      startTime: typeof w.startTime === 'string' ? w.startTime : undefined,
      targetCarbs: Math.max(0, roundMacro(asNumber(w.targetCarbs))),
      targetProtein: Math.max(0, roundMacro(asNumber(w.targetProtein))),
      targetFat: Math.max(0, roundMacro(asNumber(w.targetFat))),
    });
  }
  return out;
}

/** Retain the fueling-plan subset needed for calorie/macro analysis sheets. */
export function mapFuelingPlanAnalysis(plan: unknown): FuelingPlanAnalysis | null {
  if (!plan || typeof plan !== 'object') return null;
  const root = plan as Record<string, unknown>;
  const totalsRaw = planDailyTotals(plan);
  if (!totalsRaw && !Array.isArray(root.windows)) return null;

  const modeRaw = totalsRaw?.baseCaloriesMode;
  const baseCaloriesMode = modeRaw === 'MANUAL_NON_EXERCISE' || modeRaw === 'AUTO' ? modeRaw : null;

  const dailyTotals: FuelingPlanDailyTotals = {
    calories: asOptionalNumber(totalsRaw?.calories),
    carbs: asOptionalNumber(totalsRaw?.carbs),
    protein: asOptionalNumber(totalsRaw?.protein),
    fat: asOptionalNumber(totalsRaw?.fat),
    fluid: asOptionalNumber(totalsRaw?.fluid),
    baseCalories: asOptionalNumber(totalsRaw?.baseCalories),
    baseCaloriesMode,
    activityCalories: asOptionalNumber(totalsRaw?.activityCalories),
    adjustmentCalories: asOptionalNumber(totalsRaw?.adjustmentCalories),
    fuelState: fuelStateFromPlan(plan),
    workoutCalories: mapWorkoutCalories(totalsRaw?.workoutCalories),
  };

  return {
    dailyTotals,
    windows: mapPlanWindows(root.windows),
  };
}

export function fuelStateLabel(state: 1 | 2 | 3): string {
  return state === 3 ? t('Performance day') : state === 2 ? t('Steady day') : t('Eco day');
}

/** True when the metric can open an analysis sheet (goal and/or fueling plan). */
export function canExplainMetric(day: NutritionDayTotals, label: MacroExplainLabel): boolean {
  if (day.fuelingPlan != null) return true;
  switch (label) {
    case 'Calories':
      return day.caloriesGoal != null;
    case 'Carbs':
      return day.carbsGoal != null;
    case 'Protein':
      return day.proteinGoal != null;
    case 'Fat':
      return day.fatGoal != null;
  }
}

/** Pick today’s row from GET /api/nutrition response. */
export function pickTodayNutrition(payload: unknown, today = localDateYmd()): NutritionDayTotals {
  const empty = emptyNutritionDay(today);
  if (!payload || typeof payload !== 'object') return empty;

  const root = payload as Record<string, unknown>;
  const rows = Array.isArray(root.nutrition)
    ? root.nutrition
    : Array.isArray(payload)
      ? payload
      : null;
  if (!rows) return empty;

  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const r = row as Record<string, unknown>;
    const date = r.date != null ? String(r.date).slice(0, 10) : '';
    if (date !== today) continue;

    const calories = Math.round(asNumber(r.calories));
    const protein = roundMacro(asNumber(r.protein));
    const carbs = roundMacro(asNumber(r.carbs));
    const fat = roundMacro(asNumber(r.fat));
    const waterMl = Math.round(asNumber(r.waterMl));
    const isEmpty = calories === 0 && protein === 0 && carbs === 0 && fat === 0 && waterMl === 0;

    // A day that began with a glass of water can have its targets only in the plan.
    const planTotals = planDailyTotals(r.fuelingPlan);
    const goal = (saved: unknown, planned: unknown, round: (n: number) => number) => {
      const value = asGoal(saved) ?? asGoal(planned);
      return value == null ? null : round(value);
    };
    const caloriesGoal = goal(r.caloriesGoal, planTotals?.calories, Math.round);
    const proteinGoal = goal(r.proteinGoal, planTotals?.protein, roundMacro);
    const carbsGoal = goal(r.carbsGoal, planTotals?.carbs, roundMacro);
    const fatGoal = goal(r.fatGoal, planTotals?.fat, roundMacro);
    const fluidGoalMl =
      fluidGoalFromPlan(r.fuelingPlan) != null
        ? Math.round(fluidGoalFromPlan(r.fuelingPlan)!)
        : null;

    const fuelingPlan = mapFuelingPlanAnalysis(r.fuelingPlan);
    const items = mapNutritionLoggedItems(r);
    const notes = typeof r.notes === 'string' ? r.notes : r.notes == null ? null : String(r.notes);

    return {
      id: r.id != null ? String(r.id) : null,
      date,
      calories,
      protein,
      carbs,
      fat,
      waterMl,
      isEmpty,
      items,
      notes,
      caloriesGoal,
      proteinGoal,
      carbsGoal,
      fatGoal,
      fluidGoalMl,
      hasGoals: caloriesGoal != null || proteinGoal != null || carbsGoal != null || fatGoal != null,
      fuelState: fuelStateFromPlan(r.fuelingPlan),
      fuelingPlan,
    };
  }

  return empty;
}

/**
 * Parse an optional quick-log numeric field. Comma decimals are accepted
 * (CW-484) — `Number("27,5")` was NaN, so the item logged with calories but no
 * carbs/protein/fat.
 */
function parseOptionalNumber(value: string): number | undefined {
  const n = parseDecimal(value);
  return n == null ? undefined : n;
}

export type QuickLogNumericField = 'calories' | 'protein' | 'carbs' | 'fat';

const QUICK_LOG_NUMERIC_FIELDS = ['calories', 'protein', 'carbs', 'fat'] as const;

/**
 * Add and edit must agree on the rules for the same data (CW-349), so the quick-log
 * messages are the edit sheet's constants rather than a second copy of the wording —
 * changing one can no longer leave the other behind.
 */
export const QUICK_LOG_INVALID_NUMBER = EDIT_ITEM_INVALID_NUMBER;
export const QUICK_LOG_NEGATIVE = EDIT_ITEM_NEGATIVE;

/**
 * Quick-log fields that were filled in but cannot be parsed. Callers should block
 * the save and surface these rather than posting an item with missing macros.
 */
export function quickLogInvalidFields(form: NutritionQuickLogForm): QuickLogNumericField[] {
  return QUICK_LOG_NUMERIC_FIELDS.filter(
    (key) => form[key].trim() && parseOptionalNumber(form[key]) === undefined,
  );
}

/**
 * Quick-log fields that parse fine but are negative. Kept separate from
 * {@link quickLogInvalidFields} so callers can tell "I could not read this" from
 * "I read it and it cannot be negative" and show the right message.
 */
export function quickLogNegativeFields(form: NutritionQuickLogForm): QuickLogNumericField[] {
  return QUICK_LOG_NUMERIC_FIELDS.filter((key) => {
    const parsed = parseOptionalNumber(form[key]);
    return parsed != null && parsed < 0;
  });
}

/**
 * The single validation gate for both quick-log save paths (`LogMealSheet.onSubmit`
 * and `NutritionSection.onLogItem`). Returns the message to surface, or null when
 * the form is safe to upload. A blank optional macro is "not provided", not an error.
 *
 * Unparseable is reported ahead of negative: it is the more fundamental problem, and
 * a value we could not read has no sign to complain about.
 */
export function quickLogValidationError(form: NutritionQuickLogForm): string | null {
  if (quickLogInvalidFields(form).length > 0) return QUICK_LOG_INVALID_NUMBER;
  if (quickLogNegativeFields(form).length > 0) return QUICK_LOG_NEGATIVE;
  const [calories = 0, ...macros] = QUICK_LOG_NUMERIC_FIELDS.map(
    (key) => parseOptionalNumber(form[key]) ?? 0,
  );
  if (exceedsMealLimits(calories, macros)) return MEAL_LIMIT_ERROR;
  return null;
}

export function emptyQuickLogForm(meal: MealSlot = 'SNACK'): NutritionQuickLogForm {
  return {
    meal,
    name: '',
    calories: '',
    protein: '',
    carbs: '',
    fat: '',
  };
}

export function quickLogHasContent(form: NutritionQuickLogForm): boolean {
  return Boolean(
    form.name.trim() ||
    form.calories.trim() ||
    form.protein.trim() ||
    form.carbs.trim() ||
    form.fat.trim(),
  );
}

/** The hours of the default meal schedule. */
const USUAL_MEAL_HOURS: Partial<Record<MealSlot, number>> = {
  BREAKFAST: 7,
  LUNCH: 12,
  SNACK: 15,
  DINNER: 18,
};

/** Words the server looks for as well. A snack comes first: "Evening snack" is a snack. */
const MEAL_NAMES: [MealSlot, string[]][] = [
  ['SNACK', ['snack', 'snacks']],
  ['BREAKFAST', ['breakfast', 'morning']],
  ['LUNCH', ['lunch', 'noon', 'midday']],
  ['DINNER', ['dinner', 'supper', 'evening']],
];

/** The meal that a slot of the athlete stands for, or null for a name that does not say. */
function mealOfSlot(name: string): MealSlot | null {
  const label = name.trim().toLowerCase();
  const words = label.split(/[^a-z]+/);
  return (
    MEAL_OPTIONS.find((option) => option.label.toLowerCase() === label)?.value ??
    MEAL_NAMES.find(([, names]) => names.some((word) => words.includes(word)))?.[0] ??
    null
  );
}

/** When the athlete eats: the fueling windows of the day and the meal pattern of the settings. */
export type MealSchedule = {
  windows?: FuelingPlanWindow[];
  mealPattern?: { name: string; time: string }[];
};

/** A slot whose name does not tell its meal can only stand for a meal of about the same time. */
const UNNAMED_SLOT_RANGE_MS = 3 * 60 * 60_000;

function scheduledAt(
  meal: MealSlot,
  usual: Date,
  schedule: MealSchedule,
  date: string,
  timeZone?: string | null,
): Date | null {
  const planned = (schedule.windows ?? [])
    .filter((window) => window.type === 'DAILY_BASE' && window.startTime)
    .map((window) => ({ name: window.slotName ?? '', at: new Date(window.startTime!) }));
  const pattern = (schedule.mealPattern ?? []).map(({ name, time }) => {
    const [hours, minutes] = time.split(':').map(Number);
    const at = timeOnDay(date, timeZone, hours ?? NaN, minutes ?? 0);
    return { name, at };
  });

  const distance = ({ at }: { at: Date }) => Math.abs(at.getTime() - usual.getTime());
  for (const source of [planned, pattern]) {
    const slots = source
      .filter(({ at }) => !Number.isNaN(at.getTime()))
      .sort((a, b) => distance(a) - distance(b));
    const slot =
      slots.find(({ name }) => mealOfSlot(name) === meal) ??
      slots.find((item) => !mealOfSlot(item.name) && distance(item) <= UNNAMED_SLOT_RANGE_MS);
    if (slot) return slot.at;
  }
  return null;
}

/**
 * When the meal was eaten. The server matches it to the planned meals by this time, so an entry
 * for another day gets a time on that day: the scheduled one of its meal, else the usual one.
 */
function eatenAt(
  meal: MealSlot,
  date: string,
  now: Date,
  schedule: MealSchedule,
  timeZone?: string | null,
): Date {
  if (instantDateKey(now, timeZone) === date) return now;
  const usualHour = USUAL_MEAL_HOURS[meal];
  if (usualHour == null) return timeOnDay(date, timeZone, now);
  const eaten = timeOnDay(date, timeZone, usualHour);
  return scheduledAt(meal, eaten, schedule, date, timeZone) ?? eaten;
}

export function toNutritionUploadPayload(
  form: NutritionQuickLogForm,
  date = localDateYmd(),
  now = new Date(),
  schedule: MealSchedule = {},
  timeZone?: string | null,
): NutritionUploadPayload {
  const item: NutritionItemPayload = {
    meal: form.meal,
    logged_at: eatenAt(form.meal, date, now, schedule, timeZone).toISOString(),
  };

  const name = form.name.trim();
  if (name) item.name = name;

  const calories = parseOptionalNumber(form.calories);
  const protein = parseOptionalNumber(form.protein);
  const carbs = parseOptionalNumber(form.carbs);
  const fat = parseOptionalNumber(form.fat);

  // Defence in depth (CW-349): callers gate on quickLogValidationError first, but a
  // negative macro must never reach the server — it silently decrements the day's
  // totals, which is worse than a rejected save.
  if (calories != null) item.calories = Math.max(0, Math.round(calories));
  if (protein != null) item.protein = Math.max(0, roundMacro(protein));
  if (carbs != null) item.carbs = Math.max(0, roundMacro(carbs));
  if (fat != null) item.fat = Math.max(0, roundMacro(fat));

  return { date, items: [item] };
}

export type MealHistoryEntry = {
  name: string;
  calories?: number;
  protein?: number;
  carbs?: number;
  fat?: number;
};

/**
 * Build the meal-history record for a quick-log form.
 *
 * Extracted from `LogMealSheet.onSubmit` (CW-519): the history write still used raw
 * `Number(form.protein)`, so on a comma-decimal device — where the decimal-pad's only
 * separator key emits ',' — `Number('27,5')` was NaN and the macro was silently
 * dropped from the saved entry. The upload alongside it parsed correctly (CW-349), so
 * the day's totals looked right and nothing warned the user; the loss only surfaced
 * later, when re-picking the meal from history prefilled a short form.
 *
 * Parsing goes through the same `parseOptionalNumber` → `parseDecimal` path as
 * `toNutritionUploadPayload` so the two writes cannot drift apart again. An entered zero is
 * a correction and is recorded; blank, negative and unparseable values stay `undefined`.
 */
export function toMealHistoryEntry(form: NutritionQuickLogForm): MealHistoryEntry {
  const entered = (value: string): number | undefined => {
    const n = parseOptionalNumber(value);
    return n != null && n >= 0 ? n : undefined;
  };

  return {
    // Left untrimmed on purpose — `saveMealToHistory` trims and dedupes the name itself.
    name: form.name,
    calories: entered(form.calories),
    protein: entered(form.protein),
    carbs: entered(form.carbs),
    fat: entered(form.fat),
  };
}

export function nutritionWebPath(): string {
  return '/nutrition';
}

export function roundMacro(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 10) / 10;
}

export function formatMacroGrams(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = roundMacro(value);
  return localizeDecimal(rounded);
}

/** What follows the eaten grams: " / 206 g" or " g". A line only breaks before the slash. */
export function formatGoalGrams(goal: number | null): string {
  if (goal == null) return `\u00a0${t('g')}`;
  const grams = t('{grams} g', { grams: formatMacroGrams(goal) }).replace(/ /g, '\u00a0');
  return ` /\u00a0${grams}`;
}

const WINDOW_TYPE_LABELS: Record<string, string> = {
  PRE_WORKOUT: t('Pre-workout'),
  INTRA_WORKOUT: t('Intra-workout'),
  POST_WORKOUT: t('Post-workout'),
  WORKOUT_EVENT: t('Workout'),
  TRANSITION: t('Transition'),
  DAILY_BASE: t('Meal'),
  general_day: t('Meal'),
};

/** Pick the next upcoming window from GET /api/nutrition/upcoming-plan. */
export function pickNextFuelingWindow(
  payload: unknown,
  now = new Date(),
): NextFuelingWindow | null {
  if (!payload || typeof payload !== 'object') return null;
  const windows = (payload as Record<string, unknown>).windows;
  if (!Array.isArray(windows)) return null;

  let best: NextFuelingWindow | null = null;
  let bestStart = Infinity;
  for (const w of windows) {
    if (!w || typeof w !== 'object') continue;
    const r = w as Record<string, unknown>;
    const start = Date.parse(String(r.startTime ?? ''));
    const end = Date.parse(String(r.endTime ?? ''));
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
    if (end <= now.getTime()) continue;
    if (start >= bestStart) continue;

    const slotName = typeof r.slotName === 'string' && r.slotName.trim() ? r.slotName.trim() : null;
    const type = String(r.type ?? '');
    bestStart = start;
    best = {
      endTime: new Date(end).toISOString(),
      label: (slotName && tTerm(slotName)) ?? WINDOW_TYPE_LABELS[type] ?? t('Fueling window'),
      startTime: new Date(start).toISOString(),
      targetCarbs: Math.round(asNumber(r.targetCarbs)),
      targetProtein: Math.round(asNumber(r.targetProtein)),
      workoutTitle:
        typeof r.workoutTitle === 'string' && r.workoutTitle.trim() ? r.workoutTitle.trim() : null,
    };
  }
  return best;
}

/** The time of a planned meal, in the athlete's timezone: the plan was made for that one. */
export function formatWindowTime(iso: string, timeZone?: string | null): string {
  return formatTimeInZone(iso, timeZone) ?? '';
}

/** Progress toward a goal as 0–100, clamped; null when there is no goal. */
export function goalProgressPct(value: number, goal: number | null): number | null {
  if (goal == null || goal <= 0 || !Number.isFinite(value)) return null;
  return Math.min(100, Math.max(0, Math.round((value / goal) * 100)));
}
