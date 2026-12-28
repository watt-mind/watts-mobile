import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from 'react';
import { Pressable, ScrollView, Switch, Text, TextInput, View } from 'react-native';

import { useAuth } from '@/src/auth/AuthContext';
import { canAcquireNativeSubscription } from '@/src/features/subscriptions/gating';
import { friendlyError } from '@/src/api/errors';
import { Button } from '@/src/components/Button';
import { Spinner } from '@/src/components/Spinner';
import { hapticError, hapticLight, hapticSuccess } from '@/src/lib/haptics';
import { parseDecimal } from '@/src/lib/parseDecimal';
import { useThemeColors } from '@/src/theme/useThemeColors';
import { useTabScrollPadding } from '@/src/hooks/useTabScrollPadding';

import {
  computeTargetCalories,
  computeTdee,
  defaultAdjustmentForGoal,
  invalidMealFields,
  mealDisplayName,
  parseSettingsNumber,
  QUICK_ADD_VOLUME_ML,
  quickAddVolumesError,
  SETTINGS_RANGES,
  settingsFormEquals,
  editedSettings,
  type NumberRange,
} from './mapNutritionSettings';
import {
  ACTIVITY_LEVEL_OPTIONS,
  ALLERGY_OPTIONS,
  BASE_CALORIES_MODE_OPTIONS,
  DIETARY_OPTIONS,
  GOAL_PROFILE_OPTIONS,
  INTOLERANCE_OPTIONS,
  LIFESTYLE_OPTIONS,
  PAL_MULTIPLIERS,
  PHASE_PRESETS,
  SUPPLEMENT_OPTIONS,
  TRAINING_PHASE_OPTIONS,
  type LabeledOption,
} from './nutritionSettingsOptions';
import type {
  ActivityLevel,
  BaseCaloriesMode,
  GoalProfile,
  NutritionSettingsForm as NutritionSettingsFormValues,
  NutritionSettingsState,
} from './nutritionSettingsTypes';
import { useSaveNutritionSettings } from './useNutritionSettings';
import { localizeDecimal, t } from '@/src/i18n';

function SectionCard({
  title,
  subtitle,
  badge,
  children,
}: {
  title: string;
  subtitle?: string;
  badge?: string;
  children: ReactNode;
}) {
  return (
    <View className="mt-6 overflow-hidden rounded-xl border border-border bg-card">
      <View className="border-b border-border/80 px-4 py-3">
        <View className="flex-row items-center gap-2">
          <Text
            accessibilityRole="header"
            className="flex-1 text-base font-semibold text-text-primary"
          >
            {title}
          </Text>
          {badge ? (
            <View className="rounded-md bg-brand/15 px-2 py-0.5">
              <Text className="text-xs font-semibold text-brand">{badge}</Text>
            </View>
          ) : null}
        </View>
        {subtitle ? <Text className="mt-1 text-sm text-text-muted">{subtitle}</Text> : null}
      </View>
      {children}
    </View>
  );
}

function FieldLabel({ children }: { children: ReactNode }) {
  return <Text className="mb-1.5 text-sm font-medium text-text-muted">{children}</Text>;
}

/** The number fields whose visible text can't be saved, and whether the athlete typed that text. */
type InvalidFields = Record<string, { isEdited: boolean }>;
const SetInvalidFieldsContext = createContext<Dispatch<SetStateAction<InvalidFields>>>(() => {});

function NumberField({
  label,
  value,
  onChange,
  suffix,
  range,
  signed = false,
}: {
  label: string;
  value: number | null;
  /** Called for complete, valid numbers only. */
  onChange: (n: number) => void;
  suffix?: string;
  range?: NumberRange;
  /** Adds a button for the sign, which the decimal pad of iOS lacks. */
  signed?: boolean;
}) {
  const theme = useThemeColors();
  const setInvalidFields = useContext(SetInvalidFieldsContext);
  const valueText = value == null ? '' : localizeDecimal(value);
  const [text, setText] = useState(valueText);
  const [focused, setFocused] = useState(false);
  const [previousValue, setPreviousValue] = useState(value);
  if (value !== previousValue) {
    setPreviousValue(value);
    setText((prev) => (prev === valueText || parseDecimal(prev) === value ? prev : valueText));
  }

  const invalid = (text !== '' || value != null) && parseSettingsNumber(text, range) == null;
  const isEdited = text !== valueText;
  useEffect(() => {
    if (!invalid) return;
    setInvalidFields((prev) => ({ ...prev, [label]: { isEdited } }));
    return () =>
      setInvalidFields((prev) => {
        const { [label]: _valid, ...rest } = prev;
        return rest;
      });
  }, [invalid, isEdited, label, setInvalidFields]);

  const onChangeText = (next: string) => {
    setText(next);
    const n = parseSettingsNumber(next, range);
    if (n != null) onChange(n);
  };

  return (
    <View className="border-b border-border/80 px-4 py-3">
      <FieldLabel>
        {label}
        {suffix ? ` (${suffix})` : ''}
      </FieldLabel>
      <View className="flex-row items-center gap-2">
        {signed ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('Change the sign')}
            hitSlop={8}
            className="rounded-lg border border-border-strong bg-surface px-3 py-2.5 active:opacity-80"
            onPress={() => {
              hapticLight();
              const digits = text.trim().replace(/^[+-]/, '');
              onChangeText(text.trim().startsWith('-') ? digits : `-${digits}`);
            }}
          >
            <Text className="text-base font-medium text-text-primary">+/−</Text>
          </Pressable>
        ) : null}
        <TextInput
          accessibilityLabel={label}
          keyboardType="decimal-pad"
          value={text}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChangeText={onChangeText}
          className="min-w-0 flex-1 rounded-lg border border-border-control bg-surface px-3 py-2.5 text-base text-text-primary"
          placeholderTextColor={theme.textMuted}
        />
      </View>
      {invalid && !focused ? (
        <Text accessibilityLiveRegion="polite" className="mt-1.5 text-xs text-danger">
          {!range
            ? t('Enter a valid number.')
            : range.isWhole
              ? t('Enter a whole number from {min} to {max}.', { min: range.min, max: range.max })
              : t('Enter a number from {min} to {max}.', { min: range.min, max: range.max })}
        </Text>
      ) : null}
    </View>
  );
}

/** Shows a default name in the reader's language, and stores it only once it is edited. */
function MealNameInput({
  name,
  index,
  onChange,
}: {
  name: string;
  index: number;
  onChange: (name: string) => void;
}) {
  const theme = useThemeColors();
  const [text, setText] = useState(() => mealDisplayName(name));
  const [previousName, setPreviousName] = useState(name);
  if (name !== previousName) {
    setPreviousName(name);
    // What was just typed stays, also when it is one of the default names.
    setText((prev) => (prev === name ? prev : mealDisplayName(name)));
  }

  return (
    <TextInput
      accessibilityLabel={t('Meal {index} name', { index: index + 1 })}
      value={text}
      onChangeText={(next) => {
        setText(next);
        onChange(next);
      }}
      className="min-w-0 flex-1 rounded-lg border border-border-control bg-surface px-3 py-2 text-base text-text-primary"
      placeholderTextColor={theme.textMuted}
      placeholder={t('Meal name')}
    />
  );
}

function ChoiceChips<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: LabeledOption<T>[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <View className="border-b border-border/80 px-4 py-3">
      <FieldLabel>{label}</FieldLabel>
      <View className="mt-1 flex-row flex-wrap gap-2">
        {options.map((option) => {
          const selected = option.value === value;
          return (
            <Pressable
              key={option.value}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              className={`rounded-lg px-3 py-2 ${
                selected ? 'bg-brand-action' : 'border border-border-strong bg-surface'
              } active:opacity-80`}
              onPress={() => {
                hapticLight();
                onChange(option.value);
              }}
            >
              <Text
                className={`text-sm font-medium ${selected ? 'text-on-brand' : 'text-text-primary'}`}
              >
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function MultiChips({
  label,
  options,
  values,
  onChange,
}: {
  label: string;
  options: LabeledOption[];
  values: string[];
  onChange: (next: string[]) => void;
}) {
  const selected = new Set(values);
  return (
    <View className="border-b border-border/80 px-4 py-3">
      <FieldLabel>{label}</FieldLabel>
      <View className="mt-1 flex-row flex-wrap gap-2">
        {options.map((option) => {
          const isOn = selected.has(option.value);
          return (
            <Pressable
              key={option.value}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: isOn }}
              className={`rounded-lg px-3 py-2 ${
                isOn ? 'bg-brand-action' : 'border border-border-strong bg-surface'
              } active:opacity-80`}
              onPress={() => {
                hapticLight();
                if (isOn) {
                  onChange(values.filter((v) => v !== option.value));
                } else {
                  onChange([...values, option.value]);
                }
              }}
            >
              <Text
                className={`text-sm font-medium ${isOn ? 'text-on-brand' : 'text-text-primary'}`}
              >
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function formFromState(
  state: NutritionSettingsFormValues & { weightKg?: number },
): NutritionSettingsFormValues {
  const { weightKg: _w, ...form } = state;
  return form;
}

export function NutritionSettingsForm({ initial }: { initial: NutritionSettingsState }) {
  const [invalidFields, setInvalidFields] = useState<InvalidFields>({});
  return (
    <SetInvalidFieldsContext.Provider value={setInvalidFields}>
      <SettingsFields initial={initial} invalidFields={invalidFields} />
    </SetInvalidFieldsContext.Provider>
  );
}

function SettingsFields({
  initial,
  invalidFields,
}: {
  initial: NutritionSettingsState;
  invalidFields: InvalidFields;
}) {
  const { instanceUrl } = useAuth();
  const paidTierBadge = canAcquireNativeSubscription(instanceUrl) ? 'Pro' : undefined;
  const tabBottomPad = useTabScrollPadding();
  const theme = useThemeColors();
  const saveMutation = useSaveNutritionSettings();

  const [baseline, setBaseline] = useState(() => formFromState(initial));
  const [form, setForm] = useState(() => formFromState(initial));
  const [phase, setPhase] = useState('CUSTOM');
  const [formError, setFormError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [previousInitial, setPreviousInitial] = useState(initial);

  // A number that is not valid yet is not in the form, but it is an edit all the same.
  const hasInvalidEdit = Object.values(invalidFields).some(({ isEdited }) => isEdited);
  const dirty = useMemo(
    () => hasInvalidEdit || !settingsFormEquals(form, baseline),
    [form, baseline, hasInvalidEdit],
  );

  // Background refetches update the prop; keep in-progress edits. This guarded
  // render-time adjustment follows React's derived-state pattern.
  if (initial !== previousInitial) {
    setPreviousInitial(initial);
    const next = formFromState(initial);
    setBaseline(next);
    setForm(dirty ? { ...next, ...editedSettings(form, baseline) } : next);
  }

  // The save payload de-duplicates quick-add volumes, so a typed duplicate would
  // otherwise leave Save silently greyed out (`dirty` false) with no explanation.
  // Surface the reason instead, and block Save on it (CW-542).
  const quickAddError = useMemo(
    () => quickAddVolumesError([...form.quickAddVolumes]),
    [form.quickAddVolumes],
  );
  const tdee = computeTdee(form);
  const targetCalories = computeTargetCalories(form);

  const patch = <K extends keyof NutritionSettingsFormValues>(
    key: K,
    value: NutritionSettingsFormValues[K],
  ) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setSuccessMessage(null);
  };

  const onGoalChange = (goal: GoalProfile) => {
    setForm((prev) => ({
      ...prev,
      goalProfile: goal,
      targetAdjustmentPercent: defaultAdjustmentForGoal(goal),
    }));
    setSuccessMessage(null);
  };

  const onBaseModeChange = (mode: BaseCaloriesMode) => {
    setForm((prev) => {
      let nonExercise = prev.nonExerciseBaseCalories;
      if (mode === 'MANUAL_NON_EXERCISE' && (nonExercise == null || nonExercise <= 0)) {
        const pal = PAL_MULTIPLIERS[prev.activityLevel] || 1.2;
        nonExercise = Math.round((prev.bmr ?? 1600) * pal);
      }
      return { ...prev, baseCaloriesMode: mode, nonExerciseBaseCalories: nonExercise };
    });
    setSuccessMessage(null);
  };

  const onPhaseChange = (next: string) => {
    setPhase(next);
    const preset = PHASE_PRESETS[next];
    if (!preset) return;
    setForm((prev) => ({
      ...prev,
      baseProteinPerKg: preset.baseProteinPerKg,
      baseFatPerKg: preset.baseFatPerKg,
      carbScalingFactor: preset.carbScalingFactor,
    }));
    setSuccessMessage(null);
  };

  const onSave = async () => {
    setFormError(null);
    setSuccessMessage(null);
    const payload = editedSettings(form, baseline);
    if (
      (payload.baseCaloriesMode !== undefined || payload.nonExerciseBaseCalories !== undefined) &&
      form.baseCaloriesMode === 'MANUAL_NON_EXERCISE' &&
      (form.nonExerciseBaseCalories == null || form.nonExerciseBaseCalories <= 0)
    ) {
      setFormError(t('Set a non-exercise baseline when using Manual mode.'));
      hapticError();
      return;
    }
    const invalid = [
      ...Object.keys(invalidFields).filter((key) => invalidFields[key]?.isEdited),
      ...invalidMealFields(payload.mealPattern ?? []),
    ];
    if (payload.sweatRate === 0) invalid.push(t('Sweat rate'));
    if (invalid.length > 0) {
      setFormError(t('Check these fields: {fields}', { fields: invalid.join(', ') }));
      hapticError();
      return;
    }
    if (quickAddError) {
      setFormError(quickAddError);
      hapticError();
      return;
    }
    try {
      const result = await saveMutation.mutateAsync(payload);
      setBaseline((old) => ({ ...old, ...payload }));
      setForm((current) => ({ ...current, ...payload, ...editedSettings(current, form) }));
      if (result.recalculationFailed) {
        hapticError();
        setFormError(t('Settings saved. Fueling plans could not be updated.'));
      } else {
        hapticSuccess();
        setSuccessMessage(t('Nutrition settings saved.'));
      }
    } catch (err) {
      hapticError();
      setFormError(friendlyError(err, t('Failed to save nutrition settings')));
    }
  };

  return (
    <ScrollView
      className="flex-1 bg-surface"
      contentContainerClassName="content-column px-6 pt-4"
      contentContainerStyle={{ paddingBottom: tabBottomPad }}
      keyboardShouldPersistTaps="handled"
    >
      <Text className="text-sm text-text-muted">
        {t(
          'Calibrate tracking, targets, constraints, and hydration. Meal plans and grocery stay on web.',
        )}
      </Text>

      <View className="mt-4 flex-row items-center justify-between gap-3">
        {dirty ? (
          <Text className="flex-1 text-sm text-text-muted">{t('Unsaved changes')}</Text>
        ) : (
          <View className="flex-1" />
        )}
        <Button
          label={saveMutation.isPending ? t('Saving…') : t('Save')}
          onPress={() => void onSave()}
          disabled={!dirty || quickAddError != null || saveMutation.isPending}
        />
      </View>

      {formError ? <Text className="mt-3 text-sm text-danger">{formError}</Text> : null}
      {successMessage && !dirty ? (
        <Text className="mt-3 text-sm text-brand">{successMessage}</Text>
      ) : null}
      {saveMutation.isPending ? (
        <View className="mt-3 flex-row items-center gap-2">
          <Spinner />
          <Text className="text-sm text-text-muted">
            {t('Saving and refreshing fueling plans…')}
          </Text>
        </View>
      ) : null}

      <SectionCard
        title={t('Nutrition tracking')}
        subtitle={t('Show Log & Today nutrition when enabled.')}
      >
        <View className="flex-row items-center justify-between px-4 py-3">
          <Text className="text-base text-text-primary">{t('Enable nutrition tracking')}</Text>
          <Switch
            accessibilityLabel={t('Enable nutrition tracking')}
            value={form.nutritionTrackingEnabled}
            onValueChange={(value) => {
              hapticLight();
              patch('nutritionTrackingEnabled', value);
            }}
            trackColor={{ false: theme.borderStrong, true: theme.brandAction }}
          />
        </View>
      </SectionCard>

      <SectionCard title={t('Metabolic')} subtitle={t('BMR, activity, and calorie goal profile.')}>
        <NumberField
          label={t('BMR')}
          range={SETTINGS_RANGES.bmr}
          value={form.bmr}
          suffix={t('kcal/day')}
          onChange={(n) => patch('bmr', n)}
        />
        <Text className="border-b border-border/80 px-4 py-2 text-xs text-text-muted">
          {t('Auto-calc from height/sex needs web Profile basics. Enter BMR manually here.')}
        </Text>
        <ChoiceChips
          label={t('Activity level')}
          options={ACTIVITY_LEVEL_OPTIONS}
          value={form.activityLevel}
          onChange={(v: ActivityLevel) => patch('activityLevel', v)}
        />
        <ChoiceChips
          label={t('Base calories mode')}
          options={BASE_CALORIES_MODE_OPTIONS}
          value={form.baseCaloriesMode}
          onChange={onBaseModeChange}
        />
        {form.baseCaloriesMode === 'MANUAL_NON_EXERCISE' ? (
          <NumberField
            label={t('Non-exercise baseline')}
            range={SETTINGS_RANGES.nonExerciseBaseCalories}
            value={form.nonExerciseBaseCalories}
            suffix={t('kcal')}
            onChange={(n) => patch('nonExerciseBaseCalories', n)}
          />
        ) : null}
        <View className="border-b border-border/80 px-4 py-3">
          <Text className="text-sm text-text-muted">{t('Estimated TDEE')}</Text>
          <Text className="mt-1 text-lg font-semibold text-text-primary">
            {t('{tdee} kcal', { tdee })}
          </Text>
        </View>
        <ChoiceChips
          label={t('Goal profile')}
          options={GOAL_PROFILE_OPTIONS}
          value={form.goalProfile}
          onChange={onGoalChange}
        />
        {form.goalProfile !== 'MAINTAIN' ? (
          <NumberField
            label={t('Target adjustment')}
            range={SETTINGS_RANGES.targetAdjustmentPercent}
            value={form.targetAdjustmentPercent}
            suffix="%"
            signed
            onChange={(n) => patch('targetAdjustmentPercent', n)}
          />
        ) : null}
        <View className="border-b border-border/80 px-4 py-3">
          <Text className="text-sm text-text-muted">{t('Target calories')}</Text>
          <Text className="mt-1 text-lg font-semibold text-text-primary">
            {t('{targetCalories} kcal', { targetCalories })}
          </Text>
        </View>
        <NumberField
          label={t('Metabolic floor')}
          value={Math.round(form.metabolicFloor * 100)}
          suffix="%"
          range={SETTINGS_RANGES.metabolicFloor}
          onChange={(n) => patch('metabolicFloor', n / 100)}
        />
        <View className="px-4 py-3">
          <Text className="text-sm text-text-muted">{t('Effective weight')}</Text>
          <Text className="mt-1 text-base text-text-primary">
            {t('{weightKg} kg', { weightKg: initial.weightKg })}
          </Text>
        </View>
      </SectionCard>

      <SectionCard title={t('Meal schedule')} subtitle={t('Typical meal names and times.')}>
        {form.mealPattern.map((meal, index) => (
          <View key={`meal-${index}`} className="border-b border-border/80 px-4 py-3">
            <View className="flex-row items-center gap-2">
              <MealNameInput
                name={meal.name}
                index={index}
                onChange={(name) => {
                  const next = [...form.mealPattern];
                  next[index] = { ...meal, name };
                  patch('mealPattern', next);
                }}
              />
              <TextInput
                accessibilityLabel={t('Meal {index} time', { index: index + 1 })}
                value={meal.time}
                onChangeText={(time) => {
                  const next = [...form.mealPattern];
                  next[index] = { ...meal, time };
                  patch('mealPattern', next);
                }}
                className="w-24 rounded-lg border border-border-control bg-surface px-3 py-2 text-base text-text-primary"
                placeholderTextColor={theme.textMuted}
                placeholder="HH:mm"
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('Remove meal {index}', { index: index + 1 })}
                className="rounded-lg px-2 py-2 active:opacity-70"
                onPress={() => {
                  hapticLight();
                  patch(
                    'mealPattern',
                    form.mealPattern.filter((_, i) => i !== index),
                  );
                }}
              >
                <Text className="text-sm font-medium text-danger">{t('Remove')}</Text>
              </Pressable>
            </View>
          </View>
        ))}
        <Pressable
          accessibilityRole="button"
          className="px-4 py-3 active:opacity-80"
          onPress={() => {
            hapticLight();
            patch('mealPattern', [...form.mealPattern, { name: t('New Meal'), time: '08:00' }]);
          }}
        >
          <Text className="text-sm font-semibold text-brand">{t('Add meal')}</Text>
        </Pressable>
      </SectionCard>

      <SectionCard
        title={t('Dietary constraints')}
        subtitle={t('Non-negotiables for recommendations.')}
      >
        <MultiChips
          label={t('Dietary profile')}
          options={DIETARY_OPTIONS}
          values={form.dietaryProfile}
          onChange={(v) => patch('dietaryProfile', v)}
        />
        <MultiChips
          label={t('Allergies')}
          options={ALLERGY_OPTIONS}
          values={form.foodAllergies}
          onChange={(v) => patch('foodAllergies', v)}
        />
        <MultiChips
          label={t('Intolerances')}
          options={INTOLERANCE_OPTIONS}
          values={form.foodIntolerances}
          onChange={(v) => patch('foodIntolerances', v)}
        />
        <MultiChips
          label={t('Lifestyle exclusions')}
          options={LIFESTYLE_OPTIONS}
          values={form.lifestyleExclusions}
          onChange={(v) => patch('lifestyleExclusions', v)}
        />
      </SectionCard>

      <SectionCard
        title={t('Fuel calibration')}
        subtitle={t('Fueling sensitivity and state ranges (g/kg carbs).')}
        badge={paidTierBadge}
      >
        <NumberField
          label={t('Fueling sensitivity')}
          range={SETTINGS_RANGES.fuelingSensitivity}
          value={form.fuelingSensitivity}
          onChange={(n) => patch('fuelingSensitivity', n)}
        />
        <NumberField
          label={t('Eco trigger')}
          range={SETTINGS_RANGES.fuelStateTrigger}
          value={form.fuelState1Trigger}
          onChange={(n) => patch('fuelState1Trigger', n)}
        />
        <NumberField
          label={t('Eco min')}
          range={SETTINGS_RANGES.fuelState1And2}
          value={form.fuelState1Min}
          suffix={t('g/kg')}
          onChange={(n) => patch('fuelState1Min', n)}
        />
        <NumberField
          label={t('Eco max')}
          range={SETTINGS_RANGES.fuelState1And2}
          value={form.fuelState1Max}
          suffix={t('g/kg')}
          onChange={(n) => patch('fuelState1Max', n)}
        />
        <NumberField
          label={t('Steady trigger')}
          range={SETTINGS_RANGES.fuelStateTrigger}
          value={form.fuelState2Trigger}
          onChange={(n) => patch('fuelState2Trigger', n)}
        />
        <NumberField
          label={t('Steady min')}
          range={SETTINGS_RANGES.fuelState1And2}
          value={form.fuelState2Min}
          suffix={t('g/kg')}
          onChange={(n) => patch('fuelState2Min', n)}
        />
        <NumberField
          label={t('Steady max')}
          range={SETTINGS_RANGES.fuelState1And2}
          value={form.fuelState2Max}
          suffix={t('g/kg')}
          onChange={(n) => patch('fuelState2Max', n)}
        />
        <NumberField
          label={t('Performance min')}
          range={SETTINGS_RANGES.fuelState3}
          value={form.fuelState3Min}
          suffix={t('g/kg')}
          onChange={(n) => patch('fuelState3Min', n)}
        />
        <NumberField
          label={t('Performance max')}
          range={SETTINGS_RANGES.fuelState3}
          value={form.fuelState3Max}
          suffix={t('g/kg')}
          onChange={(n) => patch('fuelState3Max', n)}
        />
      </SectionCard>

      <SectionCard
        title={t('Adaptive engine')}
        subtitle={t('Gut training, macros per kg, windows, supplements.')}
        badge={paidTierBadge}
      >
        <ChoiceChips
          label={t('Training phase preset')}
          options={TRAINING_PHASE_OPTIONS}
          value={phase}
          onChange={onPhaseChange}
        />
        <NumberField
          label={t('Current carb max')}
          range={SETTINGS_RANGES.carbMax}
          value={form.currentCarbMax}
          suffix={t('g/hr')}
          onChange={(n) => patch('currentCarbMax', n)}
        />
        <NumberField
          label={t('Ultimate carb goal')}
          range={SETTINGS_RANGES.carbMax}
          value={form.ultimateCarbGoal}
          suffix={t('g/hr')}
          onChange={(n) => patch('ultimateCarbGoal', n)}
        />
        <NumberField
          label={t('Carb scaling factor')}
          range={SETTINGS_RANGES.carbScalingFactor}
          value={form.carbScalingFactor}
          onChange={(n) => patch('carbScalingFactor', n)}
        />
        <NumberField
          label={t('Base protein')}
          range={SETTINGS_RANGES.baseProteinPerKg}
          value={form.baseProteinPerKg}
          suffix={t('g/kg')}
          onChange={(n) => patch('baseProteinPerKg', n)}
        />
        <NumberField
          label={t('Base fat')}
          range={SETTINGS_RANGES.baseFatPerKg}
          value={form.baseFatPerKg}
          suffix={t('g/kg')}
          onChange={(n) => patch('baseFatPerKg', n)}
        />
        <NumberField
          label={t('Pre-workout window')}
          range={SETTINGS_RANGES.workoutWindow}
          value={form.preWorkoutWindow}
          suffix={t('min')}
          onChange={(n) => patch('preWorkoutWindow', n)}
        />
        <NumberField
          label={t('Post-workout window')}
          range={SETTINGS_RANGES.workoutWindow}
          value={form.postWorkoutWindow}
          suffix={t('min')}
          onChange={(n) => patch('postWorkoutWindow', n)}
        />
        <MultiChips
          label={t('Supplements')}
          options={SUPPLEMENT_OPTIONS}
          values={form.enabledSupplements}
          onChange={(v) => patch('enabledSupplements', v)}
        />
      </SectionCard>

      <SectionCard title={t('Hydration')} subtitle={t('Sweat, sodium, and quick-add volumes.')}>
        <NumberField
          label={t('Sweat rate')}
          range={SETTINGS_RANGES.sweatRate}
          value={form.sweatRate}
          suffix={t('L/hr')}
          onChange={(n) => patch('sweatRate', n)}
        />
        <NumberField
          label={t('Sodium target')}
          range={SETTINGS_RANGES.sodiumTarget}
          value={form.sodiumTarget}
          suffix={t('mg/L')}
          onChange={(n) => patch('sodiumTarget', n)}
        />
        <NumberField
          label={t('Quick-add volume 1')}
          value={form.quickAddVolumes[0]}
          suffix={t('ml')}
          range={QUICK_ADD_VOLUME_ML}
          onChange={(n) =>
            patch('quickAddVolumes', [n, form.quickAddVolumes[1], form.quickAddVolumes[2]])
          }
        />
        <NumberField
          label={t('Quick-add volume 2')}
          value={form.quickAddVolumes[1]}
          suffix={t('ml')}
          range={QUICK_ADD_VOLUME_ML}
          onChange={(n) =>
            patch('quickAddVolumes', [form.quickAddVolumes[0], n, form.quickAddVolumes[2]])
          }
        />
        <NumberField
          label={t('Quick-add volume 3')}
          value={form.quickAddVolumes[2]}
          suffix={t('ml')}
          range={QUICK_ADD_VOLUME_ML}
          onChange={(n) =>
            patch('quickAddVolumes', [form.quickAddVolumes[0], form.quickAddVolumes[1], n])
          }
        />
        {quickAddError ? (
          <Text className="px-4 py-3 text-xs text-danger" testID="nutrition-quick-add-error">
            {quickAddError}
          </Text>
        ) : null}
      </SectionCard>

      <View className="mt-6">
        <Button
          label={saveMutation.isPending ? t('Saving…') : t('Save nutrition settings')}
          onPress={() => void onSave()}
          disabled={!dirty || quickAddError != null || saveMutation.isPending}
        />
      </View>
    </ScrollView>
  );
}
