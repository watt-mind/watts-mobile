/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md · designed-as-app */
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert, Pressable, Text, TextInput, View } from 'react-native';

import { friendlyError } from '@/src/api/errors';
import { useAuth } from '@/src/auth/AuthContext';
import { showActionSheet } from '@/src/components/ActionSheet';
import { AppIcon } from '@/src/components/AppIcon';
import { Button } from '@/src/components/Button';
import { Spinner } from '@/src/components/Spinner';
import { openInstanceWeb } from '@/src/features/account/openInstanceWeb';
import { useAthleteProfileQuery } from '@/src/features/profile/useProfile';
import { useAnnounce } from '@/src/hooks/useAnnounce';
import { useLargeText } from '@/src/hooks/useLargeText';
import { dateLocale, localizeDecimal, t, tn, tTerm } from '@/src/i18n';
import { localDateFromYmd, localDateYmd } from '@/src/lib/date';
import { hapticError, hapticLight, hapticSuccess } from '@/src/lib/haptics';
import { useThemeColors } from '@/src/theme/useThemeColors';

import { EditNutritionItemSheet } from './EditNutritionItemSheet';
import {
  apiMealTypeLabel,
  canExplainMetric,
  emptyQuickLogForm,
  formatFluid,
  formatMacroGrams,
  goalProgressPct,
  isPlainDrink,
  itemDisplayName,
  nutritionWebPath,
  quickLogHasContent,
  quickLogValidationError,
} from './mapNutrition';
import { hydrationPresetVolumes } from './mapNutritionSettings';
import { NutritionMacroExplainSheet } from './NutritionMacroExplainSheet';
import { DEFAULT_QUICK_ADD_VOLUMES } from './nutritionSettingsTypes';
import {
  type MacroExplainLabel,
  MEAL_OPTIONS,
  type MealSlot,
  type NutritionLoggedItem,
  type NutritionQuickLogForm,
} from './types';
import { useLogNutritionItem } from './useLogNutritionItem';
import {
  useDeleteNutritionItem,
  usePatchNutritionNotes,
  useQuickAddHydration,
  useTodayNutritionQuery,
} from './useNutrition';
import { useNutritionSettingsQuery } from './useNutritionSettings';
import { useSelectedDay } from './useSelectedDay';

const COLLAPSED_ENTRIES = 3;

function DayNotesEditor({
  nutritionId,
  serverNotes,
  loaded,
  draft,
  onDraftChange,
  onDraftSaved,
}: {
  nutritionId: string;
  serverNotes: string | null;
  /** Until then, a note could replace one that the athlete has not seen. */
  loaded: boolean;
  /** Undefined until the athlete types: only then the server's text no longer shows. */
  draft: string | undefined;
  onDraftChange: (text: string) => void;
  onDraftSaved: (text: string) => void;
}) {
  const theme = useThemeColors();
  const patchNotes = usePatchNutritionNotes();
  const notesDraft = draft ?? serverNotes ?? '';
  const [notesError, setNotesError] = useState<string | null>(null);
  useAnnounce(notesError);
  const [saveDone, setSaveDone] = useState(false);
  // What was typed while the save ran is not saved yet.
  const notesSaved = saveDone && draft === undefined;
  useAnnounce(notesSaved ? t('Notes saved.') : null);

  const onSaveNotes = async () => {
    setNotesError(null);
    setSaveDone(false);
    try {
      await patchNotes.mutateAsync({
        nutritionId,
        notes: notesDraft.trim() ? notesDraft : null,
      });
      hapticSuccess();
      onDraftSaved(notesDraft);
      setSaveDone(true);
    } catch (err) {
      hapticError();
      setNotesError(friendlyError(err, t('Could not save notes')));
    }
  };

  return (
    <View className="mt-6 rounded-xl border border-border bg-card p-4" testID="nutrition-day-notes">
      <Text className="text-sm font-semibold text-text-primary">{t('Day notes')}</Text>
      <TextInput
        testID="nutrition-day-notes-input"
        className="mt-2 min-h-[72px] rounded-xl border border-border-control bg-surface px-3 py-2.5 text-base text-text-primary"
        placeholderTextColor={theme.textMuted}
        placeholder={t('Optional note for this day')}
        accessibilityLabel={t('Day notes')}
        multiline
        editable={loaded}
        value={notesDraft}
        onChangeText={(text) => {
          onDraftChange(text);
          setSaveDone(false);
          setNotesError(null);
        }}
      />
      {notesError ? (
        <Text
          accessibilityLiveRegion="polite"
          className="mt-2 text-xs text-danger"
          testID="nutrition-day-notes-error"
        >
          {notesError}
        </Text>
      ) : null}
      {notesSaved ? (
        <Text accessibilityLiveRegion="polite" className="mt-2 text-xs font-semibold text-brand">
          {t('Notes saved.')}
        </Text>
      ) : null}
      <Button
        className="mt-3"
        label={t('Save notes')}
        testID="nutrition-day-notes-save"
        loading={patchNotes.isPending}
        disabled={!loaded}
        onPress={() => void onSaveNotes()}
      />
    </View>
  );
}

const MEAL_ICONS: Record<MealSlot, { label: string; icon: string }> = {
  BREAKFAST: { label: t('Breakfast'), icon: '🥣' },
  LUNCH: { label: t('Lunch'), icon: '🥗' },
  DINNER: { label: t('Dinner'), icon: '🍽️' },
  SNACK: { label: t('Snack'), icon: '🍎' },
  OTHER: { label: t('Other'), icon: '🍴' },
};

function GoalBar({ pct, barClassName }: { pct: number | null; barClassName: string }) {
  if (pct == null) return null;
  return (
    <View className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-border">
      <View
        className={`h-full rounded-full ${barClassName}`}
        style={{ width: `${Math.min(100, pct)}%` }}
      />
    </View>
  );
}

function MacroTile({
  label,
  value,
  goal,
  unit,
  accentClassName,
  barClassName,
  onPress,
}: {
  label: string;
  value: number;
  goal: number | null;
  unit: string;
  accentClassName: string;
  barClassName: string;
  onPress?: () => void;
}) {
  const { columnStyle } = useLargeText();
  const pct = goalProgressPct(value, goal);

  const body = (
    <>
      <View className="flex-row flex-wrap items-center justify-between">
        <Text className="text-[11px] font-bold uppercase tracking-wider text-text-muted">
          {tTerm(label)}
        </Text>
        {pct != null ? (
          <Text className="text-[11px] font-semibold text-text-muted">{pct}%</Text>
        ) : null}
      </View>
      <Text className={`mt-1 text-base font-extrabold ${accentClassName}`}>
        {formatMacroGrams(value)}
        <Text className="text-xs font-semibold text-text-muted">
          {goal != null ? ` /\u00a0${formatMacroGrams(goal)}${unit}` : unit}
        </Text>
      </Text>
      <GoalBar pct={pct} barClassName={barClassName} />
    </>
  );

  if (!onPress) {
    return (
      <View
        accessible
        className="flex-1 rounded-xl border border-border bg-card p-3"
        style={columnStyle}
      >
        {body}
      </View>
    );
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('{label} analysis', { label: tTerm(label) })}
      accessibilityValue={{
        text: `${formatMacroGrams(value)}${goal != null ? ` /\u00a0${formatMacroGrams(goal)}${unit}` : unit}`,
      }}
      className="flex-1 rounded-xl border border-border bg-card p-3 active:opacity-80"
      style={columnStyle}
      onPress={() => {
        hapticLight();
        onPress();
      }}
    >
      {body}
    </Pressable>
  );
}

function MacroField({
  label,
  value,
  onChangeText,
  editable,
  placeholder,
}: {
  label: string;
  value: string;
  onChangeText: (v: string) => void;
  editable: boolean;
  placeholder?: string;
}) {
  const theme = useThemeColors();
  return (
    <View className="mt-3 flex-1">
      <Text className="mb-1 text-xs text-text-muted">{label}</Text>
      <TextInput
        className="rounded-xl border border-border-control bg-card px-3 py-2.5 text-base text-text-primary"
        placeholderTextColor={theme.textMuted}
        accessibilityLabel={label}
        placeholder={placeholder}
        value={value}
        onChangeText={onChangeText}
        editable={editable}
        keyboardType="decimal-pad"
      />
    </View>
  );
}

type NutritionSectionProps = {
  /** Collapsed shows the last few entries; full shows every logged item. */
  entriesMode?: 'collapsed' | 'full';
};

export function NutritionSection({ entriesMode = 'full' }: NutritionSectionProps) {
  const theme = useThemeColors();

  const router = useRouter();
  const { instanceUrl } = useAuth();
  const profileQuery = useAthleteProfileQuery();
  const timeZone = profileQuery.data?.timezone;

  const {
    today: todayYmd,
    selectedDay: selectedDate,
    dayOfChange,
    showPreviousDay,
    showNextDay,
    showToday,
  } = useSelectedDay(timeZone);
  const isToday = selectedDate === todayYmd;
  // Recompute when the local calendar day rolls so "Yesterday" stays correct overnight.
  const yesterdayYmd = useMemo(() => {
    const d = new Date(`${todayYmd}T12:00:00`);
    d.setDate(d.getDate() - 1);
    return localDateYmd(d);
  }, [todayYmd]);

  const dayName = isToday ? t('Today') : selectedDate === yesterdayYmd ? t('Yesterday') : null;
  const dayDate = localDateFromYmd(selectedDate).toLocaleDateString(dateLocale(), {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  const { data: today, isLoading, isError, error, refetch } = useTodayNutritionQuery(selectedDate);
  const settings = useNutritionSettingsQuery();
  const presets = hydrationPresetVolumes(settings.data?.quickAddVolumes, DEFAULT_QUICK_ADD_VOLUMES);
  const logMutation = useLogNutritionItem();
  const hydrationMutation = useQuickAddHydration();
  const deleteItem = useDeleteNutritionItem();

  const [form, setForm] = useState<NutritionQuickLogForm>(emptyQuickLogForm());
  const [formError, setFormError] = useState<string | null>(null);
  /** The day of the last meal, which its confirmation belongs to. */
  const [savedDay, setSavedDay] = useState<string | null>(null);
  const hydrationError =
    hydrationMutation.isError && hydrationMutation.variables.date === selectedDate
      ? friendlyError(hydrationMutation.error, t('Hydration save failed'))
      : null;
  const [hydrationSaved, setHydrationSaved] = useState<{ date: string; volumeMl: number } | null>(
    null,
  );
  const [explainLabel, setExplainLabel] = useState<MacroExplainLabel | null>(null);
  /** With the day it belongs to, as the screen moves on to the next one at midnight. */
  const [editing, setEditing] = useState<{
    item: NutritionLoggedItem;
    nutritionId: string;
    date: string;
  } | null>(null);
  /** Unsaved notes by day: they wait there while another day is open. */
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string | undefined>>({});
  const [entriesExpanded, setEntriesExpanded] = useState(entriesMode === 'full');

  const allItems = today?.items ?? [];
  const visibleItems =
    entriesMode === 'collapsed' && !entriesExpanded ? allItems.slice(-COLLAPSED_ENTRIES) : allItems;
  const hiddenCount =
    entriesMode === 'collapsed' && !entriesExpanded
      ? Math.max(0, allItems.length - COLLAPSED_ENTRIES)
      : 0;

  const openExplain = (label: MacroExplainLabel) => {
    if (!today || !canExplainMetric(today, label)) return;
    setExplainLabel(label);
  };

  const update = (key: keyof NutritionQuickLogForm) => (text: string) => {
    setSavedDay(null);
    setFormError(null);
    setForm((prev) => ({ ...prev, [key]: text }));
  };

  const setMeal = (meal: MealSlot) => {
    if (logMutation.isPending) return;
    hapticLight();
    setSavedDay(null);
    setFormError(null);
    setForm((prev) => ({ ...prev, meal }));
  };

  const onLogItem = async () => {
    if (!quickLogHasContent(form)) {
      setFormError(t('Enter a name or at least one macro before saving.'));
      return;
    }
    // Same rules as the edit sheet (CW-349): unparseable or negative macros are
    // rejected here rather than posted as missing/negative values.
    const validationError = quickLogValidationError(form);
    if (validationError) {
      hapticError();
      setFormError(validationError);
      return;
    }
    setFormError(null);
    const date = dayOfChange();
    try {
      await logMutation.mutateAsync({ form, date, now: new Date(), timeZone });
      hapticSuccess();
      setForm(emptyQuickLogForm(form.meal));
      setSavedDay(date);
    } catch (err) {
      setFormError(friendlyError(err, t('Save failed')));
    }
  };

  const onHydration = async (volumeMl: number) => {
    hapticLight();
    setHydrationSaved(null);
    const date = dayOfChange();
    try {
      await hydrationMutation.mutateAsync({ date, volumeMl });
      hapticSuccess();
      setHydrationSaved({ date, volumeMl });
    } catch {
      hapticError();
    }
  };

  const openWeb = async () => {
    await openInstanceWeb(instanceUrl, nutritionWebPath());
  };

  const nutritionPatchId = today?.id ?? selectedDate;

  const confirmDeleteItem = (item: NutritionLoggedItem) => {
    if (!item.id) return;
    Alert.alert(
      t('Delete this item?'),
      t('"{name}" will be removed from this day\'s log.', { name: itemDisplayName(item) }),
      [
        { text: t('Cancel'), style: 'cancel' },
        {
          text: t('Delete'),
          style: 'destructive',
          onPress: () => {
            void (async () => {
              try {
                await deleteItem.mutateAsync({
                  nutritionId: nutritionPatchId,
                  mealType: item.mealType,
                  itemId: item.id!,
                  date: selectedDate,
                });
                hapticSuccess();
              } catch (err) {
                hapticError();
                Alert.alert(
                  t('Delete failed'),
                  friendlyError(err, t('Could not delete this item')),
                );
              }
            })();
          },
        },
      ],
    );
  };

  const onEntryPress = (item: NutritionLoggedItem) => {
    if (!item.id) return;
    hapticLight();
    showActionSheet({
      title: itemDisplayName(item),
      options: [
        {
          label: t('Edit'),
          onPress: () => setEditing({ item, nutritionId: nutritionPatchId, date: selectedDate }),
        },
        {
          label: t('Delete'),
          style: 'destructive',
          onPress: () => confirmDeleteItem(item),
        },
        { label: t('Cancel'), style: 'cancel' },
      ],
    });
  };

  return (
    <View className="mt-4">
      <Text
        accessibilityRole="header"
        className="mb-1 text-xs font-semibold uppercase tracking-widest text-text-muted"
      >
        {t('Nutrition Tracker')}
      </Text>
      <Text className="text-sm text-text-muted">
        {t('Macronutrients, quick meal logging, and hydration history.')}
      </Text>

      {/* Multi-Day Date Pager Bar */}
      <View className="mt-3 flex-row items-center justify-between">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('Previous day')}
          className="text-text-secondary p-1"
          onPress={() => {
            hapticLight();
            showPreviousDay();
          }}
        >
          <Text className="text-text-secondary text-sm font-semibold">{t('‹ Prev')}</Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('Reset to today')}
          className="items-center"
          onPress={() => {
            hapticLight();
            showToday();
          }}
        >
          <Text className="text-xs font-bold text-text-primary">{dayName ?? dayDate}</Text>
          {dayName ? <Text className="text-[11px] text-text-muted">{dayDate}</Text> : null}
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('Next day')}
          disabled={isToday}
          className={`p-1.5 ${isToday ? 'opacity-30' : 'active:opacity-70'}`}
          onPress={() => {
            if (isToday) return;
            hapticLight();
            showNextDay();
          }}
        >
          <AppIcon name="caret-right" size={16} tintColor={theme.textPrimary} />
        </Pressable>
      </View>

      {isLoading && !today ? <Spinner className="mt-4" /> : null}

      {/* Offline, the query waits: no error, no loading and no data. */}
      {isError || (!today && !isLoading) ? (
        <View className="mt-3 rounded-xl border border-danger/40 bg-tint-error p-3">
          <Text className="text-sm text-danger">
            {friendlyError(error, t('Could not load nutrition'))}
          </Text>
          <Pressable accessibilityRole="button" className="mt-2" onPress={() => void refetch()}>
            <Text className="font-semibold text-brand">{t('Retry')}</Text>
          </Pressable>
        </View>
      ) : null}

      {!isError && today ? (
        <View className="mt-4">
          {today.isEmpty && !today.hasGoals ? (
            <View className="rounded-xl border border-border bg-card px-4 py-4">
              <Text className="text-sm text-text-muted">
                {isToday ? t('No meals logged yet today.') : t('No meals logged on this day.')}
              </Text>
            </View>
          ) : (
            <View className="gap-3">
              {/* Calories & Fluid Card */}
              <View className="flex-row gap-3">
                {canExplainMetric(today, 'Calories') ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('Calories analysis')}
                    accessibilityValue={{
                      text: `${today.calories}${today.caloriesGoal != null ? ` / ${t('{kcal} kcal', { kcal: today.caloriesGoal })}` : ` ${t('kcal')}`}`,
                    }}
                    className="flex-1 rounded-xl border border-border bg-card p-3.5 active:opacity-80"
                    onPress={() => openExplain('Calories')}
                  >
                    <View className="flex-row items-center justify-between">
                      <Text className="text-[11px] font-bold uppercase tracking-wide text-text-muted">
                        {t('Calories')}
                      </Text>
                      <AppIcon name="fire" size={14} tintColor={theme.modifyOnSurface} />
                    </View>
                    <Text className="mt-2 text-2xl font-semibold text-text-primary">
                      {today.calories}
                      <Text className="text-xs font-semibold text-text-muted">
                        {today.caloriesGoal != null
                          ? ` / ${t('{kcal} kcal', { kcal: today.caloriesGoal })}`
                          : ` ${t('kcal')}`}
                      </Text>
                    </Text>
                    <GoalBar
                      pct={goalProgressPct(today.calories, today.caloriesGoal)}
                      barClassName="bg-brand"
                    />
                  </Pressable>
                ) : (
                  <View accessible className="flex-1 rounded-xl border border-border bg-card p-3.5">
                    <View className="flex-row items-center justify-between">
                      <Text className="text-[11px] font-bold uppercase tracking-wide text-text-muted">
                        {t('Calories')}
                      </Text>
                      <AppIcon name="fire" size={14} tintColor={theme.modifyOnSurface} />
                    </View>
                    <Text className="mt-2 text-2xl font-semibold text-text-primary">
                      {today.calories}
                      <Text className="text-xs font-semibold text-text-muted"> {t('kcal')}</Text>
                    </Text>
                  </View>
                )}

                {/* Water Card */}
                <View accessible className="flex-1 rounded-xl border border-border bg-card p-3.5">
                  <View className="flex-row items-center justify-between">
                    <Text className="text-[11px] font-bold uppercase tracking-wide text-text-muted">
                      {t('Hydration')}
                    </Text>
                    <AppIcon name="drop" size={14} tintColor={theme.hydrationOnSurface} />
                  </View>
                  <Text className="mt-2 text-2xl font-semibold text-text-primary">
                    {formatFluid(today.waterMl)}
                    <Text className="text-xs font-semibold text-text-muted">
                      {today.fluidGoalMl != null ? ` / ${formatFluid(today.fluidGoalMl)}` : ''}
                    </Text>
                  </Text>
                  <GoalBar
                    pct={goalProgressPct(today.waterMl, today.fluidGoalMl)}
                    barClassName="bg-hydration"
                  />
                </View>
              </View>

              {/* Macros Breakdown Row */}
              <View className="flex-row flex-wrap gap-2.5">
                <MacroTile
                  label="Carbs"
                  value={today.carbs}
                  goal={today.carbsGoal}
                  unit="g"
                  accentClassName="text-macro-carbs"
                  barClassName="bg-macro-carbs"
                  onPress={
                    canExplainMetric(today, 'Carbs') ? () => openExplain('Carbs') : undefined
                  }
                />
                <MacroTile
                  label="Protein"
                  value={today.protein}
                  goal={today.proteinGoal}
                  unit="g"
                  accentClassName="text-macro-protein"
                  barClassName="bg-macro-protein"
                  onPress={
                    canExplainMetric(today, 'Protein') ? () => openExplain('Protein') : undefined
                  }
                />
                <MacroTile
                  label="Fat"
                  value={today.fat}
                  goal={today.fatGoal}
                  unit="g"
                  accentClassName="text-macro-fat"
                  barClassName="bg-macro-fat"
                  onPress={canExplainMetric(today, 'Fat') ? () => openExplain('Fat') : undefined}
                />
              </View>
            </View>
          )}
        </View>
      ) : null}

      <NutritionMacroExplainSheet
        visible={explainLabel != null}
        label={explainLabel}
        day={today ?? null}
        weightKg={profileQuery.data?.weightKg ?? null}
        onClose={() => setExplainLabel(null)}
      />

      {/* Day entries — correctable logged items */}
      {!isError ? (
        <View className="mt-6" testID="nutrition-entries-list">
          <Text className="text-sm font-semibold text-text-primary">{t('Logged items')}</Text>
          <Text className="mt-1 text-xs text-text-muted">
            {t('Tap an item to edit or delete.')}
          </Text>

          {allItems.length === 0 ? (
            <View className="mt-3 rounded-xl border border-border bg-card px-4 py-4">
              <Text className="text-sm text-text-muted" testID="nutrition-entries-empty">
                {isToday ? t('No meals logged yet.') : t('No meals logged on this day.')}
              </Text>
            </View>
          ) : (
            <View className="mt-3 gap-2">
              {visibleItems.map((item, index) => {
                const key = item.id ?? `${item.mealType}-${index}-${item.name}`;
                const isDeleting = deleteItem.isPending && deleteItem.variables.itemId === item.id;
                const canAct = Boolean(item.id) && !deleteItem.isPending;
                const isDrink = isPlainDrink(item);
                const name = itemDisplayName(item);
                const total = isDrink
                  ? formatFluid(item.waterMl)
                  : t('{calories} kcal', { calories: item.calories });
                return (
                  <Pressable
                    key={key}
                    testID={
                      item.id ? `nutrition-entry-${item.id}` : `nutrition-entry-noid-${index}`
                    }
                    accessibilityRole={canAct ? 'button' : undefined}
                    accessibilityValue={canAct ? { text: total } : undefined}
                    accessibilityLabel={
                      canAct ? `${name}, ${apiMealTypeLabel(item.mealType)}` : undefined
                    }
                    disabled={!canAct}
                    accessibilityState={{ busy: isDeleting, disabled: !canAct }}
                    className={`rounded-xl border border-border bg-card px-3 py-3 ${
                      isDeleting ? 'opacity-40' : canAct ? 'active:opacity-80' : 'opacity-80'
                    }`}
                    onPress={() => onEntryPress(item)}
                  >
                    <View className="flex-row items-start justify-between gap-2">
                      <View className="flex-1">
                        <Text className="text-sm font-semibold text-text-primary" numberOfLines={2}>
                          {name}
                        </Text>
                        <Text className="mt-0.5 text-xs text-text-muted">
                          {apiMealTypeLabel(item.mealType)}
                          {!isDrink && item.amount != null && item.unit
                            ? ` · ${localizeDecimal(item.amount)}${item.unit}`
                            : ''}
                        </Text>
                      </View>
                      <Text className="text-text-secondary text-xs font-semibold">{total}</Text>
                    </View>
                    {isDrink ? null : (
                      <Text className="mt-1.5 text-[11px] text-text-muted">
                        {t('C {carbs}g · P {protein}g · F {fat}g', {
                          carbs: formatMacroGrams(item.carbs),
                          protein: formatMacroGrams(item.protein),
                          fat: formatMacroGrams(item.fat),
                        })}
                      </Text>
                    )}
                  </Pressable>
                );
              })}
              {hiddenCount > 0 ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={tn(
                    hiddenCount,
                    'Show {count} more item',
                    'Show {count} more items',
                  )}
                  className="py-2 active:opacity-70"
                  onPress={() => {
                    hapticLight();
                    setEntriesExpanded(true);
                  }}
                >
                  <Text className="text-center text-xs font-semibold text-brand">
                    {t('Show {count} more', { count: hiddenCount })}
                  </Text>
                </Pressable>
              ) : null}
            </View>
          )}
        </View>
      ) : null}

      {/* Day notes — one draft per day */}
      {!isError ? (
        <DayNotesEditor
          key={selectedDate}
          nutritionId={nutritionPatchId}
          serverNotes={today?.notes ?? null}
          loaded={today != null}
          draft={noteDrafts[selectedDate]}
          onDraftChange={(text) => setNoteDrafts((prev) => ({ ...prev, [selectedDate]: text }))}
          onDraftSaved={(text) =>
            setNoteDrafts((prev) =>
              prev[selectedDate] === text ? { ...prev, [selectedDate]: undefined } : prev,
            )
          }
        />
      ) : null}

      <EditNutritionItemSheet
        visible={editing != null}
        nutritionId={editing?.nutritionId ?? nutritionPatchId}
        date={editing?.date ?? selectedDate}
        item={editing?.item ?? null}
        onClose={() => setEditing(null)}
      />

      {/* Hydration Quick-Add Widget */}
      <View className="mt-6 rounded-xl border border-border bg-card p-4">
        <View className="flex-row items-center justify-between">
          <Text className="text-sm font-semibold text-text-primary">{t('Quick Hydration')}</Text>
          {today?.fluidGoalMl != null ? (
            <Text className="text-xs text-text-muted">
              {today.waterMl >= today.fluidGoalMl
                ? t('✓ Goal Reached')
                : t('{fluid} remaining', { fluid: formatFluid(today.fluidGoalMl - today.waterMl) })}
            </Text>
          ) : null}
        </View>

        <View className="mt-3 flex-row flex-wrap gap-2">
          {presets.map((ml) => (
            <Pressable
              key={ml}
              accessibilityRole="button"
              accessibilityLabel={t('Add {fluid} hydration', { fluid: formatFluid(ml) })}
              className="min-w-[45%] flex-1 flex-row items-center justify-center gap-1.5 rounded-xl border border-border-strong bg-surface py-2.5 active:opacity-80"
              onPress={() => void onHydration(ml)}
              disabled={hydrationMutation.isPending}
            >
              <Text className="text-xs font-semibold text-text-primary">+{formatFluid(ml)}</Text>
            </Pressable>
          ))}
        </View>

        {hydrationMutation.isPending ? <Spinner className="mt-2" /> : null}
        {hydrationError ? <Text className="mt-2 text-xs text-danger">{hydrationError}</Text> : null}
        {hydrationSaved?.date === selectedDate ? (
          <Text className="mt-2 text-xs font-semibold text-success">
            {t('Added {fluid}', { fluid: formatFluid(hydrationSaved.volumeMl) })}
          </Text>
        ) : null}
      </View>

      {/* Quick Meal Logger Card */}
      <View className="mt-6 rounded-xl border border-border bg-card p-4">
        <Text className="text-sm font-semibold text-text-primary">{t('Quick Log Meal')}</Text>
        <Text className="mt-1 text-xs text-text-muted">
          {t('Select meal type and enter items or macros')}
        </Text>

        {/* Meal Slot Selector */}
        <View className="mt-3 flex-row gap-2">
          {MEAL_OPTIONS.map((option) => {
            const selected = form.meal === option.value;
            const meta = MEAL_ICONS[option.value];
            return (
              <Pressable
                key={option.value}
                accessibilityRole="radio"
                accessibilityLabel={option.label}
                accessibilityState={{ checked: selected }}
                className={`flex-1 items-center justify-center rounded-xl border py-2.5 ${
                  selected ? 'border-brand bg-brand/10' : 'border-border bg-surface'
                }`}
                onPress={() => setMeal(option.value)}
              >
                <Text className="text-base">{meta.icon}</Text>
                <Text
                  className={`mt-1 text-center text-[11px] font-semibold ${
                    selected ? 'text-brand' : 'text-text-muted'
                  }`}
                  numberOfLines={2}
                >
                  {option.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View className="mt-3">
          <Text className="mb-1 text-xs text-text-muted">{t('Item Description (optional)')}</Text>
          <TextInput
            className="rounded-xl border border-border-control bg-surface px-3 py-2.5 text-base text-text-primary"
            placeholderTextColor={theme.textMuted}
            placeholder={t('e.g. Oatmeal with blueberries & whey')}
            accessibilityLabel={t('Item Description (optional)')}
            value={form.name}
            onChangeText={update('name')}
            editable={!logMutation.isPending}
          />
        </View>

        <View className="flex-row gap-2">
          <MacroField
            label={t('Calories')}
            value={form.calories}
            onChangeText={update('calories')}
            editable={!logMutation.isPending}
            placeholder="kcal"
          />
          <MacroField
            label={t('Protein (g)')}
            value={form.protein}
            onChangeText={update('protein')}
            editable={!logMutation.isPending}
            placeholder="g"
          />
        </View>
        <View className="flex-row gap-2">
          <MacroField
            label={t('Carbs (g)')}
            value={form.carbs}
            onChangeText={update('carbs')}
            editable={!logMutation.isPending}
            placeholder="g"
          />
          <MacroField
            label={t('Fat (g)')}
            value={form.fat}
            onChangeText={update('fat')}
            editable={!logMutation.isPending}
            placeholder="g"
          />
        </View>

        {formError ? <Text className="mt-3 text-xs text-danger">{formError}</Text> : null}
        {savedDay === selectedDate ? (
          <Text className="mt-3 text-xs font-semibold text-success">
            {t('Logged — totals updated.')}
          </Text>
        ) : null}

        <Button
          className="mt-4"
          label={t('Log meal')}
          onPress={() => void onLogItem()}
          loading={logMutation.isPending}
          disabled={!quickLogHasContent(form)}
        />

        <Button
          variant="secondary"
          className="mt-2.5"
          label={t('Log with AI photo estimate')}
          onPress={() =>
            router.push({
              pathname: '/(app)/(tabs)/coach',
              params: { attach: 'camera' },
            })
          }
        />
      </View>

      <Button
        variant="secondary"
        className="mt-6"
        label={t('Full meal plans & grocery on web')}
        onPress={() => void openWeb()}
      />
    </View>
  );
}
