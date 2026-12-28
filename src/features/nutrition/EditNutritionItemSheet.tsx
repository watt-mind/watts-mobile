/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md · designed-as-app */
import { announceIfRepeated, useAnnounce } from '@/src/hooks/useAnnounce';
import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';

import { Spinner } from '@/src/components/Spinner';
import { friendlyError } from '@/src/api/errors';
import { BottomSheet } from '@/src/components/BottomSheet';
import { Button } from '@/src/components/Button';
import { hapticError, hapticLight, hapticSuccess } from '@/src/lib/haptics';
import { useThemeColors } from '@/src/theme/useThemeColors';

import {
  parseEditNutritionItemForm,
  toSavedItemValues,
  toSavedVolume,
} from './editNutritionItemForm';
import {
  apiMealTypeToMealSlot,
  isPlainDrink,
  itemDisplayName,
  mealSlotToApiMealType,
} from './mapNutrition';
import type { ApiMealType, MealSlot, NutritionLoggedItem } from './types';
import { MEAL_OPTIONS } from './types';
import { usePatchNutritionItem } from './useNutrition';
import { t } from '@/src/i18n';

type Props = {
  visible: boolean;
  nutritionId: string;
  date: string;
  item: NutritionLoggedItem | null;
  onClose: () => void;
};

const EDIT_MEAL_OPTIONS = MEAL_OPTIONS.filter((o) => o.value !== 'OTHER');

function Field({
  label,
  value,
  onChangeText,
  placeholder,
  keyboardType,
  testID,
}: {
  label: string;
  value: string;
  onChangeText: (v: string) => void;
  placeholder?: string;
  keyboardType?: 'default' | 'decimal-pad';
  testID?: string;
}) {
  const theme = useThemeColors();
  return (
    <View className="mt-3">
      <Text className="mb-1 text-xs text-text-muted">{label}</Text>
      <TextInput
        testID={testID}
        accessibilityLabel={label}
        className="rounded-xl border border-border-control bg-card px-3 py-2.5 text-base text-text-primary"
        placeholderTextColor={theme.textMuted}
        placeholder={placeholder}
        value={value}
        onChangeText={onChangeText}
        keyboardType={keyboardType}
      />
    </View>
  );
}

function EditForm({
  item,
  nutritionId,
  date,
  onClose,
}: {
  item: NutritionLoggedItem;
  nutritionId: string;
  date: string;
  onClose: () => void;
}) {
  const patchItem = usePatchNutritionItem();

  const isDrink = isPlainDrink(item);
  const [opened] = useState({
    name: itemDisplayName(item),
    calories: String(item.calories),
    protein: String(item.protein),
    carbs: String(item.carbs),
    fat: String(item.fat),
    waterMl: String(item.waterMl),
  });
  const [name, setName] = useState(opened.name);
  const [calories, setCalories] = useState(opened.calories);
  const [protein, setProtein] = useState(opened.protein);
  const [carbs, setCarbs] = useState(opened.carbs);
  const [fat, setFat] = useState(opened.fat);
  const [waterMl, setWaterMl] = useState(opened.waterMl);
  const [meal, setMeal] = useState<MealSlot>(apiMealTypeToMealSlot(item.mealType));
  const [error, setError] = useState<string | null>(null);
  useAnnounce(error);

  const revision = useRef(0);
  useEffect(
    () => () => {
      revision.current++;
    },
    [name, calories, carbs, protein, fat, waterMl, meal],
  );
  const onSave = async () => {
    const saving = revision.current;
    if (!item.id) return;
    const parsed = parseEditNutritionItemForm(
      { name, calories, protein, carbs, fat, ...(isDrink ? { waterMl } : {}) },
      opened,
    );
    if (!parsed.ok) {
      hapticError();
      announceIfRepeated(parsed.error, error);
      setError(parsed.error);
      return;
    }
    const mealType: ApiMealType = mealSlotToApiMealType(meal);

    setError(null);
    try {
      await patchItem.mutateAsync({
        nutritionId,
        date,
        payload: {
          action: 'update',
          mealType,
          item: {
            id: item.id,
            ...toSavedItemValues(item, parsed.value),
            ...(item.amount != null ? { amount: item.amount } : {}),
            ...(item.unit ? { unit: item.unit } : {}),
            ...toSavedVolume(item, waterMl === opened.waterMl ? undefined : parsed.value.waterMl),
            ...(item.loggedAt ? { logged_at: item.loggedAt } : {}),
          },
          ...(item.stored ? { original: item.stored, originalMealType: item.mealType } : {}),
        },
      });
      if (saving !== revision.current) return;
      hapticSuccess();
      onClose();
    } catch (err) {
      if (saving !== revision.current) return;
      hapticError();
      setError(friendlyError(err, t('Could not update this item')));
    }
  };

  return (
    <>
      <Text accessibilityRole="header" className="mb-1 text-lg font-semibold text-text-primary">
        {t('Edit item')}
      </Text>
      <Text className="mb-2 text-sm text-text-muted">
        {t('Changes update day totals from the server.')}
      </Text>

      <Text className="mb-1 mt-2 text-xs text-text-muted">{t('Meal slot')}</Text>
      <View className="flex-row flex-wrap gap-2" testID="nutrition-edit-meal-slot">
        {EDIT_MEAL_OPTIONS.map((option) => {
          const selected = meal === option.value;
          return (
            <Pressable
              key={option.value}
              accessibilityRole="radio"
              accessibilityLabel={option.label}
              accessibilityState={{ checked: selected }}
              className={`rounded-xl border px-3 py-2 ${
                selected ? 'border-brand bg-brand/10' : 'border-border bg-card'
              }`}
              onPress={() => {
                hapticLight();
                setMeal(option.value);
              }}
            >
              <Text
                className={`text-xs font-semibold ${selected ? 'text-brand' : 'text-text-muted'}`}
              >
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <Field
        label={t('Name')}
        value={name}
        onChangeText={setName}
        placeholder={t('Meal or food name')}
        testID="nutrition-edit-name"
      />
      {isDrink ? (
        <Field
          label={t('Amount (ml)')}
          value={waterMl}
          onChangeText={setWaterMl}
          keyboardType="decimal-pad"
          testID="nutrition-edit-water"
        />
      ) : null}
      <View className="flex-row gap-2">
        <View className="flex-1">
          <Field
            label={t('Calories')}
            value={calories}
            onChangeText={setCalories}
            keyboardType="decimal-pad"
            testID="nutrition-edit-calories"
          />
        </View>
        <View className="flex-1">
          <Field
            label={t('Protein (g)')}
            value={protein}
            onChangeText={setProtein}
            keyboardType="decimal-pad"
            testID="nutrition-edit-protein"
          />
        </View>
      </View>
      <View className="flex-row gap-2">
        <View className="flex-1">
          <Field
            label={t('Carbs (g)')}
            value={carbs}
            onChangeText={setCarbs}
            keyboardType="decimal-pad"
            testID="nutrition-edit-carbs"
          />
        </View>
        <View className="flex-1">
          <Field
            label={t('Fat (g)')}
            value={fat}
            onChangeText={setFat}
            keyboardType="decimal-pad"
            testID="nutrition-edit-fat"
          />
        </View>
      </View>

      {error ? (
        <Text
          accessibilityLiveRegion="polite"
          className="mt-3 text-xs text-danger"
          testID="nutrition-edit-error"
        >
          {error}
        </Text>
      ) : null}

      {patchItem.isPending ? <Spinner className="mt-3" /> : null}

      <Button
        className="mt-4"
        label={t('Save')}
        testID="nutrition-edit-save"
        loading={patchItem.isPending}
        onPress={() => void onSave()}
      />
      <View className="mt-2">
        <Button label={t('Cancel')} variant="secondary" onPress={onClose} />
      </View>
    </>
  );
}

export function EditNutritionItemSheet({ visible, nutritionId, date, item, onClose }: Props) {
  return (
    <BottomSheet
      visible={visible && item != null}
      onClose={onClose}
      keyboard
      testID="nutrition-edit-item-sheet"
    >
      {visible && item ? (
        <EditForm
          key={item.id ?? item.name}
          item={item}
          nutritionId={nutritionId}
          date={date}
          onClose={onClose}
        />
      ) : null}
    </BottomSheet>
  );
}
