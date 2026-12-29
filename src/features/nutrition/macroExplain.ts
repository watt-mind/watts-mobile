/**
 * Display-side breakdown for nutrition analysis sheets.
 * Mirrors coach-wattz MacroExplainModal.vue (plan-first; settings optional).
 *
 * Prefer settings from GET /api/profile/nutrition (Bearer) when available;
 * calorie rows still use fuelingPlan.dailyTotals as the primary source.
 */

import { localizeDecimal, t, tTerm } from '@/src/i18n';

import { GOAL_PROFILE_OPTIONS, PAL_MULTIPLIERS } from './nutritionSettingsOptions';
import type {
  FuelingPlanAnalysis,
  FuelingPlanWindow,
  MacroExplainLabel,
  NutritionDayTotals,
} from './types';

export type MacroExplainRow = {
  label: string;
  description: string;
  value: string;
  badgeLabel?: string;
};

export type MacroExplainModel = {
  label: MacroExplainLabel;
  unit: string;
  actual: number;
  target: number;
  fuelState: number;
  rows: MacroExplainRow[];
  coachTip: string;
};

/** Optional nutrition-settings slice when a Bearer path becomes available. */
export type MacroExplainSettings = {
  weightKg?: number | null;
  bmr?: number;
  activityLevel?: string;
  baseCaloriesMode?: 'AUTO' | 'MANUAL_NON_EXERCISE';
  nonExerciseBaseCalories?: number;
  targetAdjustmentPercent?: number;
  goalProfile?: string;
  fuelingSensitivity?: number;
  baseProteinPerKg?: number;
  baseFatPerKg?: number;
};

const WORKOUT_WINDOW_TYPES = [
  'PRE_WORKOUT',
  'INTRA_WORKOUT',
  'POST_WORKOUT',
  'TRANSITION',
] as const;

function sumWindowMacro(
  windows: FuelingPlanWindow[],
  macroKey: 'targetCarbs' | 'targetProtein' | 'targetFat',
  types?: readonly string[],
): number {
  return windows
    .filter((win) => !types || types.includes(win.type))
    .reduce((sum, win) => sum + Math.max(0, Number(win[macroKey] || 0)), 0);
}

function goalProfileLabel(goalProfile: string | null | undefined): string {
  const option = GOAL_PROFILE_OPTIONS.find((item) => item.value === goalProfile);
  return option?.label ?? goalProfile ?? t('Maintain');
}

function metricActualTarget(
  day: NutritionDayTotals,
  label: MacroExplainLabel,
): { actual: number; target: number; unit: string } {
  switch (label) {
    case 'Calories':
      return {
        actual: Math.max(0, day.calories),
        target: Math.max(0, day.caloriesGoal ?? 0),
        unit: t('kcal'),
      };
    case 'Carbs':
      return {
        actual: Math.max(0, day.carbs),
        target: Math.max(0, day.carbsGoal ?? 0),
        unit: t('g'),
      };
    case 'Protein':
      return {
        actual: Math.max(0, day.protein),
        target: Math.max(0, day.proteinGoal ?? 0),
        unit: t('g'),
      };
    case 'Fat':
      return {
        actual: Math.max(0, day.fat),
        target: Math.max(0, day.fatGoal ?? 0),
        unit: t('g'),
      };
  }
}

function buildCaloriesRows(
  plan: FuelingPlanAnalysis | null,
  target: number,
  settings?: MacroExplainSettings | null,
): MacroExplainRow[] {
  const items: MacroExplainRow[] = [];
  const fp = plan?.dailyTotals;
  const s = settings || {};

  const bmrBase = Math.round(s.bmr || 1600);
  const baseCaloriesMode =
    fp?.baseCaloriesMode ||
    (s.baseCaloriesMode === 'MANUAL_NON_EXERCISE' ? 'MANUAL_NON_EXERCISE' : 'AUTO');

  const fallbackBaseCalories =
    baseCaloriesMode === 'MANUAL_NON_EXERCISE'
      ? Number(s.nonExerciseBaseCalories || 0)
      : bmrBase * (PAL_MULTIPLIERS[s.activityLevel || 'ACTIVE'] || 1.2);
  const baseCalories = Math.round(fp?.baseCalories ?? fallbackBaseCalories);

  if (baseCalories > 0 || fp?.baseCalories != null || settings) {
    if (baseCaloriesMode === 'MANUAL_NON_EXERCISE') {
      items.push({
        label: t('Manual Non-Exercise Baseline'),
        description: t(
          'Your explicit daily calorie baseline for days without structured training.',
        ),
        value: t('{kcal} kcal', { kcal: baseCalories }),
      });
    } else if (fp?.baseCalories != null || settings) {
      items.push({
        label: t('Base Calories (Auto)'),
        description: t('Computed from BMR and your selected activity level.'),
        value: t('{kcal} kcal', { kcal: baseCalories }),
      });
      if (settings?.bmr != null) {
        items.push({
          label: t('Basal Metabolic Rate (BMR)'),
          description: t('Energy required for basic life functions at rest.'),
          value: t('{kcal} kcal', { kcal: bmrBase }),
        });
      }
    }
  }

  const workouts = fp?.workoutCalories ?? [];
  if (workouts.length > 0) {
    for (const w of workouts) {
      const sourceType = w.sourceType === 'actual' ? 'actual' : 'estimated';
      items.push({
        label: w.title || t('Training Demand'),
        description:
          sourceType === 'actual'
            ? t('Actual recorded energy cost of this completed workout.')
            : t('Estimated energy cost of this workout.'),
        value: t('+{kcal} kcal', { kcal: Math.round(w.calories) }),
        badgeLabel: sourceType === 'actual' ? 'ACTUAL' : 'EST',
      });
    }
  } else if ((fp?.activityCalories ?? 0) > 5) {
    items.push({
      label: t('Training Demand'),
      description: t("Estimated energy cost of today's planned workouts."),
      value: t('+{kcal} kcal', { kcal: Math.round(fp!.activityCalories!) }),
      badgeLabel: 'EST',
    });
  }

  let adjustmentValue = fp?.adjustmentCalories ?? undefined;
  if (adjustmentValue === undefined || adjustmentValue === null) {
    if (s.targetAdjustmentPercent) {
      const subtotal = baseCalories + (fp?.activityCalories || 0);
      adjustmentValue = Math.round(subtotal * (s.targetAdjustmentPercent / 100));
    } else if (target > 0 && baseCalories > 0) {
      adjustmentValue = target - baseCalories - (fp?.activityCalories || 0);
    } else {
      adjustmentValue = 0;
    }
  }

  if (Math.abs(adjustmentValue) > 5) {
    items.push({
      label: s.goalProfile
        ? t('Goal Adjustment ({goalProfile})', { goalProfile: goalProfileLabel(s.goalProfile) })
        : t('Goal Adjustment'),
      description: t('Adjustment applied for your goal.'),
      value: t('{kcal} kcal', {
        kcal: `${adjustmentValue > 0 ? '+' : ''}${Math.round(adjustmentValue)}`,
      }),
    });
  }

  return items;
}

function buildMacroRows(
  label: 'Carbs' | 'Protein' | 'Fat',
  plan: FuelingPlanAnalysis | null,
  target: number,
  actual: number,
  fuelState: number,
  weightKg: number | null,
  settings?: MacroExplainSettings | null,
): MacroExplainRow[] {
  const items: MacroExplainRow[] = [];
  const windows = plan?.windows ?? [];
  const safeWeight = Math.max(1, weightKg || 75);
  const hasWeight = weightKg != null && weightKg > 0;
  const s = settings || {};
  const adjustmentMultiplier = 1 + (s.targetAdjustmentPercent || 0) / 100;

  const macroKey =
    label === 'Carbs' ? 'targetCarbs' : label === 'Protein' ? 'targetProtein' : 'targetFat';

  if (label === 'Carbs' && settings) {
    const sensitivity = s.fuelingSensitivity || 1.0;
    const base = target / (safeWeight * sensitivity * adjustmentMultiplier);
    items.push({
      label: t('Metabolic Baseline'),
      description: t('Based on your Fuel State {fuelState} activity intensity.', {
        fuelState: fuelState || 1,
      }),
      value: `${localizeDecimal(base.toFixed(1))} g/kg`,
    });
    items.push({
      label: t('Sensitivity Factor'),
      description: t('Global multiplier applied to your carb ranges.'),
      value: `x${sensitivity}`,
    });
    if (s.targetAdjustmentPercent) {
      items.push({
        label: t('Goal Adjustment'),
        description: t('Scaled for your current profile goal ({goalProfile}).', {
          goalProfile: goalProfileLabel(s.goalProfile),
        }),
        value: `${s.targetAdjustmentPercent > 0 ? '+' : ''}${s.targetAdjustmentPercent}%`,
      });
    }
  } else if (label === 'Protein' && (settings?.baseProteinPerKg != null || hasWeight)) {
    if (settings?.baseProteinPerKg != null) {
      items.push({
        label: t('Muscle Maintenance'),
        description: t('Standard recommendation for endurance athletes to support repair.'),
        value: `${settings.baseProteinPerKg} g/kg`,
      });
    }
    if (hasWeight) {
      items.push({
        label: t('Athlete Weight'),
        description: t('Your current weight used for scale-based calculation.'),
        value: t('{kg} kg', { kg: localizeDecimal(weightKg!.toFixed(1)) }),
      });
    }
  } else if (label === 'Fat' && (settings?.baseFatPerKg != null || hasWeight)) {
    if (settings?.baseFatPerKg != null) {
      items.push({
        label: t('Hormonal Baseline'),
        description: t('Essential fats for hormonal health and vitamin absorption.'),
        value: `${settings.baseFatPerKg} g/kg`,
      });
    }
    if (hasWeight) {
      items.push({
        label: t('Athlete Weight'),
        description: t('Your current weight used for scale-based calculation.'),
        value: t('{kg} kg', { kg: localizeDecimal(weightKg!.toFixed(1)) }),
      });
    }
  }

  const workoutAllocation = sumWindowMacro(windows, macroKey, WORKOUT_WINDOW_TYPES);
  const baseAllocation = sumWindowMacro(windows, macroKey, ['DAILY_BASE']);
  const fallbackBaseAllocation = Math.max(0, target - workoutAllocation);
  const totalAllocation = sumWindowMacro(windows, macroKey);

  if (totalAllocation > 0) {
    if (label === 'Protein') {
      items.push({
        label: t('Workout Recovery Allocation'),
        description: t('Protein specifically distributed around training windows.'),
        value: t('{grams} g', { grams: Math.round(workoutAllocation) }),
      });
    } else {
      items.push({
        label: t('Workout Window Allocation'),
        description:
          label === 'Carbs'
            ? t('Carbs assigned to pre/intra/post workout windows.')
            : t('Fat assigned to training-adjacent meals.'),
        value: t('{grams} g', { grams: Math.round(workoutAllocation) }),
      });
    }
    if (baseAllocation > 0) {
      items.push({
        label: label === 'Carbs' ? t('Daily Base Allocation') : t('Baseline Meal Allocation'),
        description:
          label === 'Carbs'
            ? t('Carbs reserved for non-workout baseline meals.')
            : t('{label} distributed across regular meal windows.', { label: tTerm(label) }),
        value: t('{grams} g', { grams: Math.round(baseAllocation) }),
      });
    } else if (fallbackBaseAllocation > 0) {
      items.push({
        label: t('Unassigned Daily Balance'),
        description: t(
          'No explicit baseline meal slots were saved for this day. This remaining {label} budget can be distributed across regular meals.',
          { label: tTerm(label.toLowerCase()) },
        ),
        value: t('{grams} g', { grams: Math.round(fallbackBaseAllocation) }),
      });
    }
  }

  if (target > 0 && hasWeight) {
    items.push({
      label: t('Final Target Intensity'),
      description: t('Resulting grams per kilogram at your current target.'),
      value: `${localizeDecimal((target / safeWeight).toFixed(2))} g/kg`,
    });
  }

  if (target > 0) {
    const kcalPerG = label === 'Fat' ? 9 : 4;
    items.push({
      label: t('Energy Contribution'),
      description: t('Calories provided by this {label} target.', {
        label: tTerm(label.toLowerCase()),
      }),
      value: t('{kcal} kcal', { kcal: Math.round(target * kcalPerG) }),
    });
    items.push({
      label: t('Progress Today'),
      description: t('Logged intake compared with your daily target.'),
      value:
        actual >= target
          ? t('{grams}g above target', { grams: Math.round(actual - target) })
          : t('{grams}g remaining', { grams: Math.round(target - actual) }),
    });
  }

  return items;
}

export function buildCoachTip(
  label: MacroExplainLabel,
  actual: number,
  target: number,
  fuelState: number,
): string {
  if (label === 'Carbs') {
    if (actual >= target && target > 0) {
      return t(
        'Daily carb target reached. Extra carbs are optional and should be used only if a timing-specific window still needs support.',
      );
    }
    return fuelState === 3
      ? t(
          'Today is a high-output day. Prioritize carbs around key windows first, then close any remaining daily gap.',
        )
      : t(
          'Lower intensity day: keep carbs steady and focus on timing around training demands rather than overfeeding late.',
        );
  }
  if (label === 'Protein') {
    return actual >= target && target > 0
      ? t(
          'Protein target is already covered. Keep the rest of the day lighter and prioritize hydration and sleep.',
        )
      : t(
          'Spread protein across 4-5 servings and prioritize one feeding in the recovery window for best muscle repair.',
        );
  }
  if (label === 'Fat') {
    return actual >= target && target > 0
      ? t(
          'Fat intake is already high for today. Keep upcoming meals lower-fat to improve digestion and preserve carb timing flexibility.',
        )
      : t(
          'Use quality fats (olive oil, nuts, avocado) and keep heavy fat away from pre/intra/post workout windows.',
        );
  }
  return t(
    'These targets are dynamic. They adjust automatically whenever your training plan or intensity changes.',
  );
}

export function buildMacroExplainModel(input: {
  label: MacroExplainLabel;
  day: NutritionDayTotals;
  weightKg?: number | null;
  settings?: MacroExplainSettings | null;
}): MacroExplainModel {
  const { label, day, settings = null } = input;
  const weightKg = settings?.weightKg ?? input.weightKg ?? null;
  const { actual, target, unit } = metricActualTarget(day, label);
  const fuelState = day.fuelState ?? day.fuelingPlan?.dailyTotals.fuelState ?? 1;

  const rows =
    label === 'Calories'
      ? buildCaloriesRows(day.fuelingPlan, target, settings)
      : buildMacroRows(label, day.fuelingPlan, target, actual, fuelState, weightKg, settings);

  return {
    label,
    unit,
    actual,
    target,
    fuelState,
    rows,
    coachTip: buildCoachTip(label, actual, target, fuelState),
  };
}
