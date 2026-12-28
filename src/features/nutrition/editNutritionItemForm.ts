/**
 * Pure parsing/validation for the "Edit item" nutrition sheet (CW-484).
 *
 * Lives outside the component so it can be tested: the sheet is a thin caller.
 *
 * The previous inline logic was `Number(protein) || 0`, which on a comma-decimal
 * keyboard turned "27,5" into NaN and then wrote ZERO grams to the server —
 * the day's protein total dropped instead of rising. A failed parse is now an
 * explicit validation error, never a silent zero.
 */

import { parseDecimal } from '@/src/lib/parseDecimal';
import { dateLocale, t } from '@/src/i18n';

import { itemDisplayName } from './mapNutrition';
import type { NutritionLoggedItem } from './types';

export type EditNutritionItemFormValues = {
  name: string;
  calories: string;
  protein: string;
  carbs: string;
  fat: string;
  /** Only for a drink without energy, whose volume can be edited. */
  waterMl?: string;
};

export type ParsedEditNutritionItem = {
  name: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  waterMl?: number;
};

export type EditNutritionItemParseResult =
  { ok: true; value: ParsedEditNutritionItem } | { ok: false; error: string };

export const EDIT_ITEM_NAME_REQUIRED = t('Enter a name for this item.');
export const EDIT_ITEM_INVALID_NUMBER = t(
  'Enter valid numbers for calories and macros (e.g. 27.5 or 27,5).',
);
export const EDIT_ITEM_NEGATIVE = t('Calories and macros cannot be negative.');

const MAX_MEAL_KCAL = 10_000;
const MAX_MEAL_MACRO_G = 2_000;

export const MEAL_LIMIT_ERROR = t(
  'That is too much for one item: at most {kcal} kcal and {grams} g of each macro.',
  {
    kcal: MAX_MEAL_KCAL.toLocaleString(dateLocale()),
    grams: MAX_MEAL_MACRO_G.toLocaleString(dateLocale()),
  },
);

/** Only catches slips such as a missing decimal point. */
export function exceedsMealLimits(calories: number, macros: number[]): boolean {
  return calories > MAX_MEAL_KCAL || macros.some((grams) => grams > MAX_MEAL_MACRO_G);
}

/** The most that the server takes as one drink. */
const MAX_DRINK_ML = 5_000;

/**
 * A cleared field means zero for this sheet (every field is prefilled from the
 * logged item, so blanking one is a deliberate "no macros here").
 * Unparseable text is rejected — it is NOT the same as zero.
 */
function parseMacroField(value: string): number | null {
  if (!value.trim()) return 0;
  return parseDecimal(value);
}

/** Values of `initial`, the form as it was opened, are not held against the limits. */
export function parseEditNutritionItemForm(
  values: EditNutritionItemFormValues,
  initial?: EditNutritionItemFormValues,
): EditNutritionItemParseResult {
  const name = values.name.trim();
  if (!name) return { ok: false, error: EDIT_ITEM_NAME_REQUIRED };

  const calories = parseMacroField(values.calories);
  const protein = parseMacroField(values.protein);
  const carbs = parseMacroField(values.carbs);
  const fat = parseMacroField(values.fat);

  if (calories == null || protein == null || carbs == null || fat == null) {
    return { ok: false, error: EDIT_ITEM_INVALID_NUMBER };
  }
  const edited = (key: 'calories' | 'protein' | 'carbs' | 'fat', value: number) =>
    values[key] === initial?.[key] ? 0 : value;
  const editedCalories = edited('calories', calories);
  const editedMacros = [edited('protein', protein), edited('carbs', carbs), edited('fat', fat)];
  if (Math.min(editedCalories, ...editedMacros) < 0) {
    return { ok: false, error: EDIT_ITEM_NEGATIVE };
  }
  if (exceedsMealLimits(editedCalories, editedMacros)) {
    return { ok: false, error: MEAL_LIMIT_ERROR };
  }

  const value = { name, calories: Math.round(calories), protein, carbs, fat };
  if (values.waterMl === undefined) return { ok: true, value };
  const waterMl = Math.round(parseDecimal(values.waterMl) ?? 0);
  if (values.waterMl !== initial?.waterMl && (waterMl < 1 || waterMl > MAX_DRINK_ML)) {
    return {
      ok: false,
      error: t('Enter an amount from {min} to {max} ml.', {
        min: 1,
        max: MAX_DRINK_ML.toLocaleString(dateLocale()),
      }),
    };
  }
  return { ok: true, value: { ...value, waterMl } };
}

/**
 * What to save of an edit. The sheet shows rounded values, so a field that was left alone keeps
 * the stored one: the server compares both to tell what the athlete changed.
 */
export function toSavedItemValues(
  item: NutritionLoggedItem,
  edited: ParsedEditNutritionItem,
): ParsedEditNutritionItem {
  const { stored } = item;
  // The sheet shows a translated name, which is not a new one.
  const isRenamed = edited.name !== item.name && edited.name !== itemDisplayName(item).trim();
  if (!stored) return isRenamed ? edited : { ...edited, name: item.name };
  const keep = (key: 'calories' | 'protein' | 'carbs' | 'fat') => {
    const value = stored[key];
    return edited[key] === item[key] && typeof value === 'number' ? value : edited[key];
  };
  return {
    name: isRenamed
      ? edited.name
      : typeof stored.name === 'string' && stored.name.trim()
        ? stored.name
        : item.name,
    calories: keep('calories'),
    protein: keep('protein'),
    carbs: keep('carbs'),
    fat: keep('fat'),
  };
}

/** The volume of an edited drink, with the amount where that names the same volume. */
export function toSavedVolume(
  item: Pick<NutritionLoggedItem, 'amount' | 'unit' | 'stored'>,
  waterMl: number | undefined,
): { water_ml?: number; amount?: number; unit?: string } {
  if (waterMl === undefined) return {};
  const unit = item.unit?.trim() || String(item.stored?.quantity ?? '').replace(/^[\d.,\s/]+/, '');
  if (
    /^(?:l|cl|dl|lit(?:er|re)s?|fl\.?\s*oz|oz|cups?|ml|millilit(?:er|re)s?)$/i.test(unit) &&
    item.unit?.toLowerCase() !== 'ml'
  )
    return { water_ml: waterMl, amount: waterMl, unit: 'ml' };
  const isMillilitres = item.amount != null && item.unit?.toLowerCase() === 'ml';
  return isMillilitres ? { water_ml: waterMl, amount: waterMl } : { water_ml: waterMl };
}
