import { afterEach, describe, expect, it } from 'vitest';

import { activateLocale } from '@/src/i18n';

import {
  EDIT_ITEM_INVALID_NUMBER,
  EDIT_ITEM_NAME_REQUIRED,
  EDIT_ITEM_NEGATIVE,
  MEAL_LIMIT_ERROR,
  parseEditNutritionItemForm,
  toSavedItemValues,
  toSavedVolume,
} from '../editNutritionItemForm';
import { itemDisplayName } from '../mapNutrition';

const base = { name: 'Greek yogurt', calories: '120', protein: '20', carbs: '8', fat: '3' };

describe('parseEditNutritionItemForm (CW-484)', () => {
  it('parses dot decimals', () => {
    const result = parseEditNutritionItemForm({ ...base, protein: '27.5' });
    expect(result).toEqual({
      ok: true,
      value: { name: 'Greek yogurt', calories: 120, protein: 27.5, carbs: 8, fat: 3 },
    });
  });

  it('parses comma decimals instead of writing ZERO grams', () => {
    const result = parseEditNutritionItemForm({ ...base, protein: '27,5' });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.protein).toBe(27.5);
  });

  it('accepts comma decimals in every macro field', () => {
    const result = parseEditNutritionItemForm({
      name: 'Meal',
      calories: '512,4',
      protein: '27,5',
      carbs: '60,25',
      fat: '12,1',
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toEqual({
        name: 'Meal',
        calories: 512, // calories are whole kcal
        protein: 27.5,
        carbs: 60.25,
        fat: 12.1,
      });
    }
  });

  it('rejects unparseable input rather than zeroing it', () => {
    const result = parseEditNutritionItemForm({ ...base, protein: 'twenty' });
    expect(result).toEqual({ ok: false, error: EDIT_ITEM_INVALID_NUMBER });
  });

  it('treats a cleared field as an explicit zero', () => {
    const result = parseEditNutritionItemForm({ ...base, fat: '' });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.fat).toBe(0);
  });

  it('requires a name', () => {
    expect(parseEditNutritionItemForm({ ...base, name: '   ' })).toEqual({
      ok: false,
      error: EDIT_ITEM_NAME_REQUIRED,
    });
  });

  it('trims the name', () => {
    const result = parseEditNutritionItemForm({ ...base, name: '  Oats  ' });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.name).toBe('Oats');
  });

  it('rejects negative values', () => {
    expect(parseEditNutritionItemForm({ ...base, carbs: '-1' })).toEqual({
      ok: false,
      error: EDIT_ITEM_NEGATIVE,
    });
    expect(parseEditNutritionItemForm({ ...base, calories: '-0,5' })).toEqual({
      ok: false,
      error: EDIT_ITEM_NEGATIVE,
    });
  });

  it('rounds calories to whole kcal', () => {
    const result = parseEditNutritionItemForm({ ...base, calories: '120,6' });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.calories).toBe(121);
  });
});

describe('limits', () => {
  it('refuses amounts that no meal has', () => {
    const error = { ok: false, error: MEAL_LIMIT_ERROR };
    expect(parseEditNutritionItemForm({ ...base, calories: '12000' })).toEqual(error);
    expect(parseEditNutritionItemForm({ ...base, carbs: '2001' })).toEqual(error);
  });

  it('lets an item that was stored with too much be renamed, but not raised', () => {
    const opened = { ...base, calories: '12000', carbs: '2500' };
    const renamed = parseEditNutritionItemForm({ ...opened, name: 'Yogurt' }, opened);
    expect(renamed).toMatchObject({ ok: true, value: { name: 'Yogurt', calories: 12000 } });
    const raised = parseEditNutritionItemForm({ ...opened, calories: '13000' }, opened);
    expect(raised).toEqual({ ok: false, error: MEAL_LIMIT_ERROR });
  });
});

describe('a drink', () => {
  const water = { name: 'Water', calories: '0', protein: '0', carbs: '0', fat: '0' };

  it('reads the volume', () => {
    const result = parseEditNutritionItemForm({ ...water, waterMl: '330' });
    expect(result).toMatchObject({ ok: true, value: { waterMl: 330 } });
  });

  it.each(['', '0', '5001'])('refuses "%s" ml', (waterMl) => {
    expect(parseEditNutritionItemForm({ ...water, waterMl }).ok).toBe(false);
  });

  it('can be renamed with a stored volume above the limit', () => {
    const opened = { ...water, waterMl: '6000' };
    expect(parseEditNutritionItemForm({ ...opened, name: 'Tea' }, opened).ok).toBe(true);
  });

  it('changes the amount only where that is the volume', () => {
    expect(toSavedVolume({ amount: 250, unit: 'ml' }, 330)).toEqual({ water_ml: 330, amount: 330 });
    expect(toSavedVolume({ amount: 1, unit: 'glass' }, 330)).toEqual({ water_ml: 330 });
    expect(toSavedVolume({ amount: 1, unit: 'glass' }, undefined)).toEqual({});
  });
});

describe('a water entry in another language', () => {
  afterEach(() => activateLocale('en', 'en-US'));

  const water = {
    id: 'w1',
    mealType: 'snacks' as const,
    name: 'Water',
    calories: 0,
    protein: 0,
    carbs: 0,
    fat: 0,
    waterMl: 250,
    loggedAt: null,
    stored: { name: 'Water' },
  };
  const saved = { name: '', calories: 0, protein: 0, carbs: 0, fat: 0 };

  it('keeps the stored name unless the athlete renames it', () => {
    activateLocale('de', 'de-DE');
    const shown = itemDisplayName(water);
    expect(shown).toBe('Wasser');
    expect(toSavedItemValues(water, { ...saved, name: shown }).name).toBe('Water');
    expect(toSavedItemValues({ ...water, stored: undefined }, { ...saved, name: shown }).name).toBe(
      'Water',
    );
    expect(toSavedItemValues(water, { ...saved, name: 'Sprudel' }).name).toBe('Sprudel');
  });
});

it('keeps drink amounts consistent with hydration', () => {
  for (const item of [
    { amount: 0.5, unit: 'l' },
    { amount: 8, unit: 'oz' },
    { stored: { quantity: '500 ml' } },
  ])
    expect(toSavedVolume(item, 750)).toEqual({ water_ml: 750, amount: 750, unit: 'ml' });
});
