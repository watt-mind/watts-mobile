import type { ActivityLevel, BaseCaloriesMode, GoalProfile } from './nutritionSettingsTypes';
import { t } from '@/src/i18n';

export type LabeledOption<T extends string = string> = { label: string; value: T };

export const ACTIVITY_LEVEL_OPTIONS: LabeledOption<ActivityLevel>[] = [
  { label: t('Sedentary'), value: 'SEDENTARY' },
  { label: t('Lightly Active'), value: 'LIGHTLY_ACTIVE' },
  { label: t('Active'), value: 'ACTIVE' },
  { label: t('Moderately Active'), value: 'MODERATELY_ACTIVE' },
  { label: t('Very Active'), value: 'VERY_ACTIVE' },
  { label: t('Extra Active'), value: 'EXTRA_ACTIVE' },
];

export const BASE_CALORIES_MODE_OPTIONS: LabeledOption<BaseCaloriesMode>[] = [
  { label: t('Auto (BMR × Activity)'), value: 'AUTO' },
  { label: t('Manual (No Exercise Baseline)'), value: 'MANUAL_NON_EXERCISE' },
];

export const GOAL_PROFILE_OPTIONS: LabeledOption<GoalProfile>[] = [
  { label: t('Lose Weight'), value: 'LOSE' },
  { label: t('Maintain'), value: 'MAINTAIN' },
  { label: t('Gain Muscle'), value: 'GAIN' },
];

export const DIETARY_OPTIONS: LabeledOption[] = [
  { label: t('Vegan'), value: 'VEGAN' },
  { label: t('Vegetarian'), value: 'VEGETARIAN' },
  { label: t('Gluten-Free'), value: 'GLUTEN_FREE' },
  { label: t('Dairy-Free'), value: 'DAIRY_FREE' },
  { label: t('Low-FODMAP'), value: 'LOW_FODMAP' },
  { label: t('Keto'), value: 'KETO' },
  { label: t('Paleo'), value: 'PALEO' },
  { label: t('Mediterranean'), value: 'MEDITERRANEAN' },
  { label: t('Halal'), value: 'HALAL' },
  { label: t('Kosher'), value: 'KOSHER' },
];

export const ALLERGY_OPTIONS: LabeledOption[] = [
  { label: t('Peanuts'), value: 'PEANUTS' },
  { label: t('Tree Nuts'), value: 'TREE_NUTS' },
  { label: t('Milk / Dairy'), value: 'MILK' },
  { label: t('Eggs'), value: 'EGGS' },
  { label: t('Wheat'), value: 'WHEAT' },
  { label: t('Soy'), value: 'SOY' },
  { label: t('Fish'), value: 'FISH' },
  { label: t('Shellfish'), value: 'SHELLFISH' },
  { label: t('Sesame'), value: 'SESAME' },
  { label: t('Mustard'), value: 'MUSTARD' },
  { label: t('Celery'), value: 'CELERY' },
];

export const INTOLERANCE_OPTIONS: LabeledOption[] = [
  { label: t('Lactose'), value: 'LACTOSE' },
  { label: t('Fructose'), value: 'FRUCTOSE' },
  { label: t('Histamine'), value: 'HISTAMINE' },
  { label: t('Nightshades'), value: 'NIGHTSHADES' },
  { label: t('Sulfites'), value: 'SULFITES' },
  { label: t('Yeast'), value: 'YEAST' },
  { label: t('Legumes / Beans'), value: 'LEGUMES' },
  { label: t('Artificial Sweeteners'), value: 'SWEETENERS' },
];

export const LIFESTYLE_OPTIONS: LabeledOption[] = [
  { label: t('No Alcohol'), value: 'NO_ALCOHOL' },
  { label: t('No Caffeine'), value: 'NO_CAFFEINE' },
  { label: t('No Refined Sugar'), value: 'NO_REFINED_SUGAR' },
  { label: t('No Seed Oils'), value: 'NO_SEED_OILS' },
  { label: t('No Processed Foods'), value: 'NO_PROCESSED_FOODS' },
  { label: t('No Artificial Sweeteners'), value: 'NO_SWEETENERS' },
  { label: t('No Carbonated Drinks'), value: 'NO_SODA' },
  { label: t('No Pork'), value: 'NO_PORK' },
  { label: t('No Red Meat'), value: 'NO_RED_MEAT' },
];

export const SUPPLEMENT_OPTIONS: LabeledOption[] = [
  { label: t('Caffeine'), value: 'caffeine' },
  { label: t('Nitrates / Beetroot'), value: 'nitrates' },
  { label: t('Beta-Alanine'), value: 'beta_alanine' },
  { label: t('Creatine'), value: 'creatine' },
  { label: t('Sodium Bicarbonate'), value: 'sodium_bicarbonate' },
  { label: t('Glycerol'), value: 'glycerol' },
  { label: t('Electrolytes'), value: 'electrolytes' },
  { label: 'Omega-3', value: 'omega_3' },
  { label: t('Vitamin D'), value: 'vitamin_d' },
  { label: t('Iron'), value: 'iron' },
  { label: t('Magnesium'), value: 'magnesium' },
  { label: t('Tart Cherry'), value: 'tart_cherry' },
  { label: t('Collagen'), value: 'collagen' },
  { label: t('Probiotics'), value: 'probiotics' },
  { label: 'CoQ10', value: 'coq10' },
];

export const TRAINING_PHASE_OPTIONS: LabeledOption[] = [
  { label: t('Base Phase'), value: 'BASE' },
  { label: t('Build Phase'), value: 'BUILD' },
  { label: t('Taper / Race Week'), value: 'RACE' },
  { label: t('Custom'), value: 'CUSTOM' },
];

export const PHASE_PRESETS: Record<
  string,
  { baseProteinPerKg: number; baseFatPerKg: number; carbScalingFactor: number }
> = {
  BASE: { baseProteinPerKg: 1.8, baseFatPerKg: 1.2, carbScalingFactor: 0.8 },
  BUILD: { baseProteinPerKg: 1.6, baseFatPerKg: 0.9, carbScalingFactor: 1.1 },
  RACE: { baseProteinPerKg: 1.4, baseFatPerKg: 0.6, carbScalingFactor: 1.4 },
};

/** Mirrors web NutritionSettings.vue palMultipliers (ACTIVE falls back to 1.2). */
export const PAL_MULTIPLIERS: Record<string, number> = {
  SEDENTARY: 1.2,
  LIGHTLY_ACTIVE: 1.375,
  MODERATELY_ACTIVE: 1.55,
  VERY_ACTIVE: 1.725,
  EXTRA_ACTIVE: 1.9,
};
