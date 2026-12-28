/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md · designed-as-app */
import { announceIfRepeated, useAnnounce } from '@/src/hooks/useAnnounce';
import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Image,
  Keyboard,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { friendlyError } from '@/src/api/errors';
import {
  estimatePhotoNutrition,
  searchFoodDatabase,
  type FoodItemResult,
  type DetectedFoodItem,
  type PhotoEstimateContext,
  type PhotoNutritionEstimate,
} from '@/src/features/nutrition/api';
import { BarcodeScannerModal } from '@/src/features/nutrition/BarcodeScannerModal';
import { PortionCalculatorModal } from '@/src/features/nutrition/PortionCalculatorModal';
import { Button } from '@/src/components/Button';
import { AppIcon } from '@/src/components/AppIcon';
import { Spinner } from '@/src/components/Spinner';
import {
  getMealHistory,
  saveMealToHistory,
  type UserMealHistoryItem,
} from '@/src/features/nutrition/mealHistoryStorage';
import {
  emptyQuickLogForm,
  formatMacroGrams,
  quickLogHasContent,
  quickLogValidationError,
  toMealHistoryEntry,
} from '@/src/features/nutrition/mapNutrition';
import {
  confidenceLabel,
  loggedMealContributions,
  saveMealDateLabel,
  type EstimateConfidence,
  type LogMealSheetMode,
} from '@/src/features/nutrition/logMealSheetMode';
import { resolvePickerPhoto } from '@/src/features/nutrition/resolvePickerPhoto';
import {
  MEAL_OPTIONS,
  type MealSlot,
  type NutritionQuickLogForm,
} from '@/src/features/nutrition/types';
import { useLogNutritionItem } from '@/src/features/nutrition/useLogNutritionItem';
import { useTodayNutritionQuery } from '@/src/features/nutrition/useNutrition';
import { useNutritionSettingsQuery } from '@/src/features/nutrition/useNutritionSettings';
import { useAthleteProfileQuery } from '@/src/features/profile/useProfile';
import { useSelectedDay } from '@/src/features/nutrition/useSelectedDay';
import {
  deviceMediaLibraryPort,
  mediaLibraryAvailable,
} from '@/src/features/nutrition/mediaLibraryPort';
import {
  resolveSaveToLibraryFeedback,
  saveMealPhotoToLibrary,
} from '@/src/features/nutrition/saveMealPhotoToLibrary';
import {
  loadPhotoMealSettings,
  setSavePhotoToLibrary,
} from '@/src/features/nutrition/photoMealSettings';
import {
  type PhotoCaptureSettings,
  resolvePhotoCaptureSettings,
  resolvePhotoSourceLaunch,
} from '@/src/features/nutrition/photoSourceLaunch';
import { usePhotoMealSettings } from '@/src/features/nutrition/usePhotoMealSettings';
import { KeepScreenOpen } from '@/src/features/nutrition/KeepScreenOpen';
import { NutritionTargetsCard } from '@/src/features/nutrition/NutritionTargetsCard';
import { hapticError, hapticLight, hapticSuccess } from '@/src/lib/haptics';
import { parseDecimal } from '@/src/lib/parseDecimal';
import { SheetKeyboardView } from '@/src/components/SheetKeyboardView';
import { useKeyboardOverlap } from '@/src/hooks/useKeyboardOverlap';
import { useReduceMotion } from '@/src/hooks/useReduceMotion';
import { CAMERA_BLOCKED, PHOTOS_BLOCKED, requestAccess } from '@/src/lib/permissionAccess';
import { useThemeColors } from '@/src/theme/useThemeColors';
import { t } from '@/src/i18n';
import { SheetBody } from '@/src/components/SheetBody';

/** Delay past fullScreenModal + system picker presentation so the first open isn't cancelled. */
const AUTO_OPEN_PICKER_DELAY_MS = 450;

const MEAL_ICONS: Record<MealSlot, { label: string; icon: string }> = {
  BREAKFAST: { label: t('Breakfast'), icon: '🥣' },
  LUNCH: { label: t('Lunch'), icon: '🥗' },
  DINNER: { label: t('Dinner'), icon: '🍽️' },
  SNACK: { label: t('Snack'), icon: '🍎' },
  OTHER: { label: t('Other'), icon: '🍴' },
};

function MacroRatioBar({ form }: { form: NutritionQuickLogForm }) {
  const carbs = parseDecimal(form.carbs) ?? 0;
  const protein = parseDecimal(form.protein) ?? 0;
  const fat = parseDecimal(form.fat) ?? 0;

  const carbsCal = carbs * 4;
  const proteinCal = protein * 4;
  const fatCal = fat * 9;
  const total = carbsCal + proteinCal + fatCal;

  if (total <= 0) return null;

  const carbsPct = Math.round((carbsCal / total) * 100);
  const proteinPct = Math.round((proteinCal / total) * 100);
  const fatPct = Math.max(0, 100 - carbsPct - proteinPct);

  return (
    <View className="mb-4 rounded-xl border border-border bg-card p-3">
      <View className="mb-2 flex-row items-center justify-between">
        <Text className="text-xs font-semibold text-text-primary">{t('Macro Distribution')}</Text>
        <Text className="text-[11px] text-text-muted">
          {t('{total} kcal', { total: Math.round(total) })}
        </Text>
      </View>

      <View className="h-2.5 w-full flex-row overflow-hidden rounded-full bg-border">
        {carbsPct > 0 ? (
          <View style={{ width: `${carbsPct}%` }} className="h-full bg-macro-carbs" />
        ) : null}
        {proteinPct > 0 ? (
          <View style={{ width: `${proteinPct}%` }} className="h-full bg-macro-protein" />
        ) : null}
        {fatPct > 0 ? (
          <View style={{ width: `${fatPct}%` }} className="h-full bg-macro-fat" />
        ) : null}
      </View>

      <View className="mt-2 flex-row items-center justify-between">
        <View className="flex-row items-center gap-1.5">
          <View className="h-2 w-2 rounded-full bg-macro-carbs" />
          <Text className="text-[11px] text-text-muted">
            {t('Carbs {carbsPct}%', { carbsPct })}
          </Text>
        </View>
        <View className="flex-row items-center gap-1.5">
          <View className="h-2 w-2 rounded-full bg-macro-protein" />
          <Text className="text-[11px] text-text-muted">
            {t('Protein {proteinPct}%', { proteinPct })}
          </Text>
        </View>
        <View className="flex-row items-center gap-1.5">
          <View className="h-2 w-2 rounded-full bg-macro-fat" />
          <Text className="text-[11px] text-text-muted">{t('Fat {fatPct}%', { fatPct })}</Text>
        </View>
      </View>
    </View>
  );
}

function DetectedItemsChips({ items }: { items: DetectedFoodItem[] }) {
  if (!items || items.length === 0) return null;

  return (
    <View className="mb-4">
      <Text
        accessibilityRole="header"
        className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-text-muted"
      >
        {t('Detected Components')}
      </Text>
      <View className="flex-row flex-wrap gap-1.5">
        {items.map((item, index) => (
          <View
            key={`${item.name}-${index}`}
            className="flex-row items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1.5"
          >
            <Text className="text-xs font-medium text-text-primary">
              {item.name}
              {item.portion ? ` (${item.portion})` : ''}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

interface LogMealSheetProps {
  visible: boolean;
  onClose: () => void;
  autoOpenPicker?: boolean;
  presentation?: 'sheet' | 'screen';
}

type CapturedPhoto = {
  uri: string;
  base64: string;
  mimeType: string;
};

type LoggedMealSnapshot = {
  /** The day it was saved for. The sheet can move on to the next one at midnight. */
  date: string;
  name: string;
  photoUri: string | null;
  coachInsight: string | null;
  calories: string;
  protein: string;
  carbs: string;
  fat: string;
};

type NutritionModalStage = 'sheet' | 'scanner' | 'portion' | 'transition';

const NUTRIENT_ICONS = {
  Energy: { icon: 'fire' },
  Protein: { icon: 'barbell' },
  Carbs: { icon: 'grains' },
  Fat: { icon: 'drop-half' },
} as const;

const ANALYZING_MESSAGES = [
  t('Scanning photo for food items…'),
  t('Estimating portion sizes & macros…'),
  t('Formulating Coach Insight…'),
] as const;

function MacroFields({
  form,
  themeMuted,
  editable,
  update,
}: {
  form: NutritionQuickLogForm;
  themeMuted: string;
  editable: boolean;
  update: (key: keyof NutritionQuickLogForm) => (text: string) => void;
}) {
  return (
    <View className="mb-4 gap-3 rounded-xl border border-border bg-card p-4">
      <View className="flex-row gap-2">
        <View className="flex-1">
          <Text className="mb-1 text-xs text-text-muted">{t('Calories (kcal)')}</Text>
          <TextInput
            className="rounded-xl border border-border-control bg-surface px-3 py-2.5 text-base text-text-primary"
            placeholderTextColor={themeMuted}
            placeholder="kcal"
            value={form.calories}
            accessibilityLabel={t('Calories (kcal)')}
            onChangeText={update('calories')}
            keyboardType="decimal-pad"
            editable={editable}
          />
        </View>
        <View className="flex-1">
          <Text className="mb-1 text-xs text-text-muted">{t('Protein (g)')}</Text>
          <TextInput
            className="rounded-xl border border-border-control bg-surface px-3 py-2.5 text-base text-text-primary"
            placeholderTextColor={themeMuted}
            placeholder="g"
            value={form.protein}
            accessibilityLabel={t('Protein (g)')}
            onChangeText={update('protein')}
            keyboardType="decimal-pad"
            editable={editable}
          />
        </View>
      </View>

      <View className="flex-row gap-2">
        <View className="flex-1">
          <Text className="mb-1 text-xs text-text-muted">{t('Carbs (g)')}</Text>
          <TextInput
            className="rounded-xl border border-border-control bg-surface px-3 py-2.5 text-base text-text-primary"
            placeholderTextColor={themeMuted}
            placeholder="g"
            value={form.carbs}
            accessibilityLabel={t('Carbs (g)')}
            onChangeText={update('carbs')}
            keyboardType="decimal-pad"
            editable={editable}
          />
        </View>
        <View className="flex-1">
          <Text className="mb-1 text-xs text-text-muted">{t('Fat (g)')}</Text>
          <TextInput
            className="rounded-xl border border-border-control bg-surface px-3 py-2.5 text-base text-text-primary"
            placeholderTextColor={themeMuted}
            placeholder="g"
            value={form.fat}
            accessibilityLabel={t('Fat (g)')}
            onChangeText={update('fat')}
            keyboardType="decimal-pad"
            editable={editable}
          />
        </View>
      </View>
    </View>
  );
}

function MealSlotPicker({
  value,
  onSelect,
}: {
  value: MealSlot;
  onSelect: (meal: MealSlot) => void;
}) {
  return (
    <View className="mb-4 flex-row gap-2">
      {MEAL_OPTIONS.map((option) => {
        const selected = value === option.value;
        const meta = MEAL_ICONS[option.value];
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityLabel={option.label}
            accessibilityState={{ checked: selected }}
            className={`flex-1 items-center justify-center rounded-xl border py-2.5 ${
              selected ? 'border-brand bg-brand/10' : 'border-border bg-card'
            }`}
            onPress={() => onSelect(option.value)}
          >
            <Text className="text-lg">{meta.icon}</Text>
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
  );
}

function SuccessContributionTile({
  label,
  value,
  order,
  reduceMotion,
}: {
  label: string;
  value: string;
  order: number;
  reduceMotion: boolean;
}) {
  const theme = useThemeColors();
  const opacity = useSharedValue(reduceMotion ? 1 : 0);
  const translateY = useSharedValue(reduceMotion ? 0 : 12);
  const icon = NUTRIENT_ICONS[label as keyof typeof NUTRIENT_ICONS] ?? NUTRIENT_ICONS.Energy;
  const tintColor =
    label === 'Energy'
      ? theme.modifyOnSurface
      : label === 'Protein'
        ? theme.recoveryOnSurface
        : label === 'Carbs'
          ? theme.brandOnSurface
          : theme.zones[5];

  useEffect(() => {
    const delay = reduceMotion ? 0 : 220 + order * 80;
    opacity.value = withDelay(delay, withTiming(1, { duration: reduceMotion ? 100 : 280 }));
    translateY.value = withDelay(delay, withTiming(0, { duration: reduceMotion ? 100 : 280 }));
  }, [opacity, order, reduceMotion, translateY]);

  const style = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: translateY.value }],
  }));

  return (
    <Animated.View
      accessible
      className="w-[48%] flex-row items-center gap-2.5 rounded-lg bg-surface px-3 py-2.5"
      style={style}
    >
      <View className="h-8 w-8 items-center justify-center rounded-full bg-border">
        <AppIcon name={icon.icon} size={16} tintColor={tintColor} />
      </View>
      <View className="min-w-0 flex-1">
        <Text className="text-xs text-text-muted" numberOfLines={2}>
          {label}
        </Text>
        <Text className="mt-0.5 text-base font-semibold text-text-primary" numberOfLines={2}>
          {value}
        </Text>
      </View>
    </Animated.View>
  );
}

function LoggedMealSuccess({
  timeZone,
  meal,
  day,
  isRefreshing,
  onDone,
  onLogAnother,
}: {
  meal: LoggedMealSnapshot;
  timeZone?: string | null;
  day: ReturnType<typeof useTodayNutritionQuery>['data'];
  isRefreshing: boolean;
  onDone: () => void;
  onLogAnother: () => void;
}) {
  const theme = useThemeColors();
  const reduceMotion = useReduceMotion();
  const markOpacity = useSharedValue(reduceMotion ? 1 : 0);
  const markScale = useSharedValue(reduceMotion ? 1 : 0.72);
  const headingOpacity = useSharedValue(reduceMotion ? 1 : 0);
  const headingTranslateY = useSharedValue(reduceMotion ? 0 : 10);
  // The success panel has no live region, so Android announces it too.
  useAnnounce(t('Meal logged successfully'), { android: true });

  useEffect(() => {
    const duration = reduceMotion ? 100 : 380;
    markOpacity.value = withTiming(1, { duration });
    markScale.value = withTiming(1, { duration });
    headingOpacity.value = withDelay(
      reduceMotion ? 0 : 120,
      withTiming(1, { duration: reduceMotion ? 100 : 300 }),
    );
    headingTranslateY.value = withDelay(
      reduceMotion ? 0 : 120,
      withTiming(0, { duration: reduceMotion ? 100 : 300 }),
    );
  }, [headingOpacity, headingTranslateY, markOpacity, markScale, reduceMotion]);

  const markStyle = useAnimatedStyle(() => ({
    opacity: markOpacity.value,
    transform: [{ scale: markScale.value }],
  }));

  const headingStyle = useAnimatedStyle(() => ({
    opacity: headingOpacity.value,
    transform: [{ translateY: headingTranslateY.value }],
  }));

  const nutrients = loggedMealContributions(meal);

  return (
    <View className="pb-2">
      <View className="items-center pb-6 pt-4">
        <Animated.View
          accessibilityRole="image"
          accessibilityLabel={t('Meal logged successfully')}
          className="h-20 w-20 items-center justify-center rounded-full border-4 border-brand/20 bg-brand-action"
          style={markStyle}
        >
          <AppIcon name="check" size={34} tintColor={theme.onBrand} />
        </Animated.View>
        <Animated.View className="items-center" style={headingStyle}>
          <Text className="mt-3 text-center text-sm text-text-muted">
            {t('{name} is now part of {saveMealDateLabel}.', {
              name: meal.name || t('Your meal'),
              saveMealDateLabel: saveMealDateLabel(meal.date, new Date(), timeZone).toLowerCase(),
            })}
          </Text>
        </Animated.View>
      </View>

      {meal.photoUri ? (
        <Image
          source={{ uri: meal.photoUri }}
          className="mb-4 h-40 w-full rounded-2xl"
          resizeMode="cover"
          accessibilityLabel={t('Logged meal photo for {name}', { name: meal.name || 'meal' })}
        />
      ) : null}

      {nutrients.length > 0 ? (
        <View className="mb-4 rounded-xl border border-border bg-card p-4">
          <Text className="text-sm font-semibold text-text-primary">{t('Added to your day')}</Text>
          <View className="mt-3 flex-row flex-wrap justify-between gap-y-2">
            {nutrients.map((item, index) => (
              <SuccessContributionTile
                key={item.label}
                label={item.label}
                value={item.value}
                order={index}
                reduceMotion={reduceMotion}
              />
            ))}
          </View>
        </View>
      ) : null}

      {meal.coachInsight ? (
        <View className="mb-4 rounded-xl border border-brand/40 bg-tint-success px-4 py-3.5">
          <View className="flex-row items-center gap-2">
            <AppIcon name="sparkle" size={16} tintColor={theme.brandOnSurface} />
            <Text className="text-sm font-semibold text-brand">{t('Coach Insight')}</Text>
          </View>
          <Text className="mt-2 text-sm leading-5 text-text-body">{meal.coachInsight}</Text>
        </View>
      ) : null}

      <View className="mb-5">
        <View className="mb-2 flex-row items-center justify-between">
          <Text className="text-sm font-semibold text-text-primary">{t('Your updated day')}</Text>
          {isRefreshing ? <Text className="text-xs text-text-muted">{t('Updating…')}</Text> : null}
        </View>
        <NutritionTargetsCard
          day={day}
          isLoading={isRefreshing && !day}
          showHydration
          selectedDate={meal.date}
          showDateHeader
        />
      </View>

      <Button label={t('Done')} onPress={onDone} haptic={false} />
      <Button
        label={t('Log another meal')}
        variant="secondary"
        className="mt-2.5"
        onPress={onLogAnother}
      />
    </View>
  );
}

/** A photo whose analysis failed; it stays so that the analysis can run again. */
function UnanalyzedPhoto({ uri, className = '' }: { uri: string; className?: string }) {
  return (
    <View className={`h-40 w-full overflow-hidden rounded-xl ${className}`}>
      <Image
        source={{ uri }}
        style={{ width: '100%', height: '100%' }}
        resizeMode="cover"
        accessibilityLabel={t('Captured meal photo')}
      />
    </View>
  );
}

export function LogMealSheet({
  visible,
  onClose,
  autoOpenPicker,
  presentation = 'sheet',
}: LogMealSheetProps) {
  const theme = useThemeColors();
  const logMutation = useLogNutritionItem();
  const timeZone = useAthleteProfileQuery().data?.timezone;
  const { sourceMode, saveToLibrary } = usePhotoMealSettings();
  // Screen presentation is a native-stack route: KeyboardAvoidingView collapses the
  // ScrollView under the header there, so use the overlap hook instead (see the hook's docs).
  const { containerRef: screenContainerRef, overlap: keyboardOverlap } = useKeyboardOverlap();

  const [mode, setMode] = useState<LogMealSheetMode>('compose');
  const {
    today,
    selectedDay: selectedDateYmd,
    dayOfChange,
    showPreviousDay,
    showNextDay,
    showToday,
  } = useSelectedDay(timeZone);
  const [form, setForm] = useState<NutritionQuickLogForm>(emptyQuickLogForm());
  const [historyItems, setHistoryItems] = useState<UserMealHistoryItem[]>([]);
  const [showMacros, setShowMacros] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useAnnounce(error);
  /** Non-blocking "Save Photos to Library" outcome — never blocks meal logging. */
  const [libraryNotice, setLibraryNotice] = useState<string | null>(null);
  const [capturedPhoto, setCapturedPhoto] = useState<CapturedPhoto | null>(null);
  const [estimateConfidence, setEstimateConfidence] = useState<EstimateConfidence | undefined>();
  const [estimateInsight, setEstimateInsight] = useState<string | undefined>();
  const [estimateItems, setEstimateItems] = useState<DetectedFoodItem[]>([]);
  const [loggedMeal, setLoggedMeal] = useState<LoggedMealSnapshot | null>(null);

  const [analyzingStep, setAnalyzingStep] = useState(0);

  // Search Database & Barcode State
  const [composeTab, setComposeTab] = useState<'quick' | 'search' | 'photo'>('quick');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<FoodItemResult[]>([]);
  const [isSearchingFood, setIsSearchingFood] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  /** Monotonic id so only the newest food search may write results. */
  const searchRequestRef = useRef(0);
  /** Monotonic id so only the newest photo, from the picker to its estimate, may change the form. */
  const photoRequestRef = useRef(0);
  /** Set at once, unlike `isPending`: a second tap must not log the meal twice. */
  const savingRef = useRef(false);
  /**
   * iOS will drop a Modal presentation while another Modal is still presented or
   * dismissing. Keep exactly one native modal visible and advance from onDismiss.
   */
  const pendingModalStageRef = useRef<Exclude<NutritionModalStage, 'transition'> | null>(null);
  const [modalStage, setModalStage] = useState<NutritionModalStage>('sheet');
  const [selectedSearchItem, setSelectedSearchItem] = useState<FoodItemResult | null>(null);

  const nutritionQuery = useTodayNutritionQuery(loggedMeal?.date ?? selectedDateYmd, {
    enabled: visible,
  });
  // Ready by the time a meal is logged for an earlier day.
  useNutritionSettingsQuery({ enabled: visible && selectedDateYmd !== today });
  const { data: dayNutrition, isLoading: isNutritionLoading, isFetching } = nutritionQuery;

  useEffect(() => {
    if (mode !== 'analyzing') return;
    const interval = setInterval(() => {
      setAnalyzingStep((prev) => (prev + 1) % ANALYZING_MESSAGES.length);
    }, 1600);
    return () => clearInterval(interval);
  }, [mode]);

  useEffect(() => {
    // Invalidate any in-flight photo analysis on unmount so it cannot apply its
    // estimate after the component is gone.
    return () => {
      photoRequestRef.current += 1;
    };
  }, []);

  useEffect(() => {
    if (composeTab !== 'search') return;
    const trimmed = searchQuery.trim();
    if (trimmed.length < 2) {
      const resetTimer = setTimeout(() => {
        // Invalidate anything still in flight so it cannot repopulate the cleared list.
        searchRequestRef.current += 1;
        setSearchResults([]);
        setIsSearchingFood(false);
        setSearchError(null);
      }, 0);
      return () => clearTimeout(resetTimer);
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      const requestId = ++searchRequestRef.current;
      setIsSearchingFood(true);
      setSearchError(null);
      try {
        const results = await searchFoodDatabase(trimmed);
        // Responses can land out of order: a slow "chick" must not overwrite "chicken".
        if (cancelled || requestId !== searchRequestRef.current) return;
        setSearchResults(results);
      } catch (err) {
        if (cancelled || requestId !== searchRequestRef.current) return;
        setSearchError(err instanceof Error ? err.message : t('Failed to search food database'));
      } finally {
        // Only the newest request may clear the spinner, or a stale one turns it off
        // while a newer search is still running.
        if (!cancelled && requestId === searchRequestRef.current) setIsSearchingFood(false);
      }
    }, 300);

    return () => {
      // Covers unmount and tab/query changes before the newer request has claimed an id.
      cancelled = true;
      clearTimeout(timer);
    };
  }, [composeTab, searchQuery]);

  const resetSheetState = () => {
    // Invalidate any photo analysis still in flight so a late/stale response cannot
    // apply itself into the next session (cancel, close, or a fast reopen).
    photoRequestRef.current += 1;
    setMode('compose');
    setComposeTab('quick');
    setSearchQuery('');
    setSearchResults([]);
    setIsSearchingFood(false);
    setSearchError(null);
    pendingModalStageRef.current = null;
    setModalStage('sheet');
    setSelectedSearchItem(null);
    showToday();
    setForm(emptyQuickLogForm());
    setShowMacros(false);
    setError(null);
    setLibraryNotice(null);
    setCapturedPhoto(null);
    setEstimateConfidence(undefined);
    setEstimateInsight(undefined);
    setEstimateItems([]);
    setLoggedMeal(null);
    setAnalyzingStep(0);
  };

  const transitionToModal = (next: Exclude<NutritionModalStage, 'transition'>) => {
    if (Platform.OS === 'ios') {
      pendingModalStageRef.current = next;
      setModalStage('transition');
      return;
    }

    if (next === 'sheet') setSelectedSearchItem(null);
    setModalStage(next);
  };

  const completeModalTransition = () => {
    const next = pendingModalStageRef.current;
    pendingModalStageRef.current = null;
    if (!next) return;

    if (next === 'sheet') setSelectedSearchItem(null);
    setModalStage(next);
  };

  const openBarcodeScanner = () => {
    hapticLight();
    transitionToModal('scanner');
  };

  const openPortionCalculator = (item: FoodItemResult) => {
    hapticLight();
    setSelectedSearchItem(item);
    transitionToModal('portion');
  };

  const handleClose = () => {
    // Closing now would lose the meal if the request fails.
    if (savingRef.current) return;
    Keyboard.dismiss();
    resetSheetState();
    onClose();
  };

  // The form is cleared once it is saved, so it takes no changes while the save runs.
  const handlePrevDate = () => {
    if (!savingRef.current) showPreviousDay();
  };

  const handleNextDate = () => {
    if (!savingRef.current) showNextDay();
  };

  const canGoNext = selectedDateYmd < today;

  const loadHistory = async () => {
    const items = await getMealHistory();
    setHistoryItems(items);
  };

  const update = (key: keyof NutritionQuickLogForm) => (text: string) => {
    if (savingRef.current) return;
    setError(null);
    setForm((prev) => ({ ...prev, [key]: text }));
  };

  const setMeal = (meal: MealSlot) => {
    if (savingRef.current) return;
    hapticLight();
    setError(null);
    setForm((prev) => ({ ...prev, meal }));
  };

  const handleSelectHistoryItem = (item: UserMealHistoryItem) => {
    if (savingRef.current) return;
    hapticLight();
    setError(null);
    setShowMacros(true);
    setForm((prev) => ({
      ...prev,
      name: item.name,
      calories: item.calories > 0 ? String(Math.round(item.calories)) : '',
      protein: item.protein > 0 ? formatMacroGrams(item.protein) : '',
      carbs: item.carbs > 0 ? formatMacroGrams(item.carbs) : '',
      fat: item.fat > 0 ? formatMacroGrams(item.fat) : '',
    }));
  };

  const applyEstimate = (estimate: PhotoNutritionEstimate) => {
    setForm((prev) => ({
      ...prev,
      name: estimate.name,
      calories: estimate.calories > 0 ? String(Math.round(estimate.calories)) : '',
      protein: formatMacroGrams(estimate.protein),
      carbs: formatMacroGrams(estimate.carbs),
      fat: formatMacroGrams(estimate.fat),
      meal: estimate.meal ?? prev.meal,
    }));
    setEstimateConfidence(estimate.confidence);
    setEstimateInsight(estimate.coachInsight);
    setEstimateItems(estimate.items ?? []);
    setMode('review');
  };

  const clearEstimate = () => {
    photoRequestRef.current += 1;
    setCapturedPhoto(null);
    setEstimateConfidence(undefined);
    setEstimateInsight(undefined);
    setEstimateItems([]);
    setForm(emptyQuickLogForm());
    setShowMacros(false);
    setError(null);
    setMode('compose');
  };

  const enterLogged = async (mealName: string, date: string) => {
    photoRequestRef.current += 1;
    setLoggedMeal({
      date,
      name: mealName.trim(),
      // A photo whose analysis failed is not of this meal.
      photoUri: mode === 'review' ? (capturedPhoto?.uri ?? null) : null,
      coachInsight: estimateInsight?.trim() || null,
      calories: form.calories,
      protein: form.protein,
      carbs: form.carbs,
      fat: form.fat,
    });
    setMode('logged');
    setCapturedPhoto(null);
    setEstimateConfidence(undefined);
    setEstimateInsight(undefined);
    setEstimateItems([]);
    setShowMacros(false);
    setForm(emptyQuickLogForm());
    hapticSuccess();
    try {
      await nutritionQuery.refetch();
    } catch {
      // Totals may still refresh via invalidation; keep confirmation visible.
    }
  };

  const onSubmit = async () => {
    if (savingRef.current) return;
    if (!quickLogHasContent(form)) {
      hapticError();
      const message = t('Enter a meal name or select a history item.');
      announceIfRepeated(message, error);
      setError(message);
      return;
    }
    // Same rules as the edit sheet (CW-349): unparseable or negative macros are
    // rejected here rather than posted as missing/negative values.
    const validationError = quickLogValidationError(form);
    if (validationError) {
      hapticError();
      announceIfRepeated(validationError, error);
      setError(validationError);
      return;
    }
    setError(null);
    // A photo that is still on its way must not replace the meal that is being saved.
    photoRequestRef.current += 1;
    const mealName = form.name;
    const date = dayOfChange();
    savingRef.current = true;
    try {
      await logMutation.mutateAsync({ form, date, now: new Date(), timeZone });

      // Same parsing as the upload above (CW-519) — raw Number() dropped comma decimals.
      const updatedHistory = await saveMealToHistory(toMealHistoryEntry(form));
      setHistoryItems(updatedHistory);

      savingRef.current = false;
      await enterLogged(mealName, date);
    } catch (err) {
      savingRef.current = false;
      hapticError();
      setError(friendlyError(err, t('Could not log meal')));
    }
  };

  const analyzeCapturedPhoto = async (photo: CapturedPhoto) => {
    // Guard against a stale response landing after cancel/close or a fast reopen —
    // mirrors the searchRequestRef pattern used for food search above.
    const requestId = ++photoRequestRef.current;
    setError(null);
    setAnalyzingStep(0);
    setMode('analyzing');
    setCapturedPhoto(photo);
    try {
      const context: PhotoEstimateContext = {
        selectedDate: selectedDateYmd,
        targetCalories: dayNutrition?.caloriesGoal ?? undefined,
        targetProtein: dayNutrition?.proteinGoal ?? undefined,
        targetCarbs: dayNutrition?.carbsGoal ?? undefined,
        targetFat: dayNutrition?.fatGoal ?? undefined,
      };
      const estimate = await estimatePhotoNutrition(photo.base64, photo.mimeType, context);
      // The sheet may have been cancelled/closed or reopened while this was in flight —
      // only the request that is still current may apply its estimate into the form.
      if (requestId !== photoRequestRef.current) return;
      applyEstimate(estimate);
      hapticSuccess();
    } catch (err) {
      if (requestId !== photoRequestRef.current) return;
      hapticError();
      setError(friendlyError(err, t('Could not analyze meal photo')));
      // The photo stays, so that the analysis can run again without a new one.
      setMode('compose');
      // The form still holds the estimate of the photo that this one replaced.
      if (mode === 'review') setForm(emptyQuickLogForm());
      setEstimateConfidence(undefined);
      setEstimateInsight(undefined);
      setEstimateItems([]);
    }
  };

  const handlePickerDismissedWithoutPhoto = () => {
    if (mode === 'review') return;
    setMode('compose');
  };

  const beginAnalyzeFromPickerAsset = async (
    asset: { uri?: string | null; base64?: string | null; mimeType?: string | null },
    isCurrent: () => boolean,
    options?: { saveCapturedToLibrary?: boolean },
  ) => {
    const photo = await resolvePickerPhoto(asset);
    if (!isCurrent()) return;
    if (!photo) {
      hapticError();
      setError(t('Could not read the selected photo. Try again or pick a different image.'));
      handlePickerDismissedWithoutPhoto();
      return;
    }

    // Saving to the camera roll is a side effect of capture: it may report a
    // problem, but it must never stop the meal from being analyzed/logged.
    if (options?.saveCapturedToLibrary) {
      const outcome = await saveMealPhotoToLibrary(
        {
          enabled: true,
          uri: photo.uri,
          supported: mediaLibraryAvailable,
        },
        deviceMediaLibraryPort,
      );
      if (!isCurrent()) return;
      const feedback = resolveSaveToLibraryFeedback(outcome);
      setLibraryNotice(feedback.notice);
      if (feedback.disableSetting) {
        // The toggle can no longer do what it promises — stop lying about it.
        void setSavePhotoToLibrary(false);
      }
    }

    await analyzeCapturedPhoto(photo);
  };

  /** Tells whether the sheet still waits for the photo that is being chosen now. */
  const startPhotoRequest = () => {
    const requestId = ++photoRequestRef.current;
    return () => requestId === photoRequestRef.current;
  };

  const handleTakePhoto = async (options?: { saveToLibrary?: boolean }) => {
    const isCurrent = startPhotoRequest();
    hapticLight();
    setError(null);
    setLibraryNotice(null);
    try {
      const ImagePicker = await import('expo-image-picker');
      const granted = await requestAccess(
        () => ImagePicker.getCameraPermissionsAsync(),
        () => ImagePicker.requestCameraPermissionsAsync(),
        CAMERA_BLOCKED,
      );
      if (!isCurrent()) return;
      if (!granted) {
        setError(t('Camera permission is required to analyze meal photos.'));
        handlePickerDismissedWithoutPhoto();
        return;
      }
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        quality: 0.8,
        base64: true,
      });
      if (!isCurrent()) return;
      if (result.canceled || !result.assets?.[0]) {
        handlePickerDismissedWithoutPhoto();
        return;
      }

      await beginAnalyzeFromPickerAsset(result.assets[0], isCurrent, {
        saveCapturedToLibrary: options?.saveToLibrary ?? saveToLibrary,
      });
    } catch (err) {
      if (!isCurrent()) return;
      hapticError();
      setError(friendlyError(err, t('Could not analyze meal photo')));
      handlePickerDismissedWithoutPhoto();
    }
  };

  const handlePickPhoto = async () => {
    const isCurrent = startPhotoRequest();
    hapticLight();
    setError(null);
    try {
      const ImagePicker = await import('expo-image-picker');
      const granted = await requestAccess(
        () => ImagePicker.getMediaLibraryPermissionsAsync(),
        () => ImagePicker.requestMediaLibraryPermissionsAsync(),
        PHOTOS_BLOCKED,
      );
      if (!isCurrent()) return;
      if (!granted) {
        setError(t('Photo library permission is required to select meal photos.'));
        handlePickerDismissedWithoutPhoto();
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        quality: 0.8,
        base64: true,
      });
      if (!isCurrent()) return;
      if (result.canceled || !result.assets?.[0]) {
        handlePickerDismissedWithoutPhoto();
        return;
      }

      await beginAnalyzeFromPickerAsset(result.assets[0], isCurrent);
    } catch (err) {
      if (!isCurrent()) return;
      hapticError();
      setError(friendlyError(err, t('Could not analyze meal photo')));
      handlePickerDismissedWithoutPhoto();
    }
  };

  const launchPhotoSourceAfterAlert = (launch: () => void) => {
    const isCurrent = startPhotoRequest();
    // Alert dismissal + system picker back-to-back often no-ops on the first try.
    setTimeout(() => {
      if (isCurrent()) launch();
    }, 100);
  };

  /**
   * `override` carries settings read straight from storage (see the auto-open
   * effect below): the rendered `sourceMode`/`saveToLibrary` can still be the
   * pre-hydration defaults on the very first render.
   */
  const handleChoosePhotoSource = (override?: Partial<PhotoCaptureSettings> | null) => {
    hapticLight();
    const settings = resolvePhotoCaptureSettings({ sourceMode, saveToLibrary }, override);
    const launch = resolvePhotoSourceLaunch(settings.sourceMode);
    if (launch === 'camera') {
      void handleTakePhoto({ saveToLibrary: settings.saveToLibrary });
    } else if (launch === 'library') {
      void handlePickPhoto();
    } else {
      Alert.alert(t('Photo Estimate with AI'), t('Choose photo source to analyze your meal:'), [
        {
          text: t('Take Photo'),
          onPress: () =>
            launchPhotoSourceAfterAlert(
              () => void handleTakePhoto({ saveToLibrary: settings.saveToLibrary }),
            ),
        },
        {
          text: t('Choose from Library'),
          onPress: () => launchPhotoSourceAfterAlert(() => void handlePickPhoto()),
        },
        { text: t('Cancel'), style: 'cancel' },
      ]);
    }
  };

  useEffect(() => {
    if (!visible) return;

    let cancelled = false;
    const openTimeout = setTimeout(
      () => {
        if (cancelled) return;
        resetSheetState();
        void loadHistory();
        if (autoOpenPicker) {
          // Read the saved photo preference from storage rather than relying
          // on the first render's values: the store only starts hydrating
          // once the component has mounted, so a quick action launched from
          // a cold start would otherwise always fall back to "Ask every
          // time" — exactly the fast path the preference exists for.
          void loadPhotoMealSettings().then((settings) => {
            if (cancelled) return;
            handleChoosePhotoSource(settings);
          });
        }
      },
      autoOpenPicker ? AUTO_OPEN_PICKER_DELAY_MS : 0,
    );

    return () => {
      cancelled = true;
      clearTimeout(openTimeout);
    };
    // Reset and optionally start capture only on visibility/route-entry edges.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, autoOpenPicker]);

  const handleRetake = () => {
    hapticLight();
    setEstimateConfidence(undefined);
    handleChoosePhotoSource();
  };

  const handleLogAnother = () => {
    setMode('compose');
    setForm(emptyQuickLogForm());
    setShowMacros(false);
    setError(null);
    setLibraryNotice(null);
    setCapturedPhoto(null);
    setEstimateConfidence(undefined);
    setEstimateInsight(undefined);
    setEstimateItems([]);
    setLoggedMeal(null);
  };

  const subtitle =
    mode === 'review'
      ? t('Review estimate, edit if needed, then save')
      : mode === 'logged'
        ? t('Your day has been updated')
        : mode === 'analyzing'
          ? t('Estimating meal from photo')
          : presentation === 'screen'
            ? t('Capture, review, then save')
            : t('Personal food history & quick logging');

  const confidenceCopy = confidenceLabel(estimateConfidence);
  const title =
    mode === 'logged'
      ? t('Meal logged')
      : presentation === 'screen'
        ? t('Photo Meal')
        : t('Log Meal');

  const content = (
    <>
      {presentation === 'sheet' ? (
        <View className="mb-4 h-1 w-10 self-center rounded-full bg-border-strong" />
      ) : null}

      <View className="mb-3 flex-row items-center justify-between">
        <View className="flex-1 pr-3">
          <Text accessibilityRole="header" className="text-xl font-bold text-text-primary">
            {title}
          </Text>
          <Text className="text-xs text-text-muted">{subtitle}</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={mode === 'logged' ? t('Done') : t('Cancel meal logging')}
          hitSlop={8}
          onPress={handleClose}
          disabled={logMutation.isPending}
          className={`p-1 active:opacity-70 ${logMutation.isPending ? 'opacity-50' : ''}`}
        >
          <Text
            className={`text-base font-semibold ${
              mode === 'logged' ? 'text-brand' : 'text-text-muted'
            }`}
          >
            {mode === 'logged' ? t('Done') : t('Cancel')}
          </Text>
        </Pressable>
      </View>

      <ScrollView
        key={mode}
        style={presentation === 'screen' ? { flex: 1 } : { flexShrink: 1 }}
        contentContainerStyle={{
          paddingBottom: presentation === 'screen' ? 32 + keyboardOverlap : 8,
          // Keep compose/analyzing content laid out after camera/library modals dismiss.
          ...(presentation === 'screen' ? { flexGrow: 1 } : null),
        }}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        nestedScrollEnabled
      >
        {mode === 'logged' && loggedMeal ? (
          <LoggedMealSuccess
            meal={loggedMeal}
            timeZone={timeZone}
            day={dayNutrition}
            isRefreshing={isFetching}
            onDone={handleClose}
            onLogAnother={handleLogAnother}
          />
        ) : null}

        {mode === 'analyzing' ? (
          <View className="mb-2 items-center rounded-xl border border-border bg-card p-5">
            {capturedPhoto?.uri ? (
              <View className="relative mb-4 h-40 w-full overflow-hidden rounded-xl">
                <Image
                  source={{ uri: capturedPhoto.uri }}
                  style={{ width: '100%', height: '100%' }}
                  resizeMode="cover"
                  accessibilityLabel={t('Captured meal photo')}
                />
                <View className="absolute inset-0 rounded-xl border-2 border-brand/40 bg-brand/10" />
              </View>
            ) : null}
            <Spinner size="large" />
            <Text className="mt-3 text-base font-semibold text-text-primary">
              {ANALYZING_MESSAGES[analyzingStep]}
            </Text>
            <Text className="mt-1 text-center text-xs text-text-muted">
              {t('Coach Watts AI is evaluating your meal photo')}
            </Text>
          </View>
        ) : null}

        {mode === 'review' ? (
          <View>
            {capturedPhoto?.uri ? (
              <Image
                source={{ uri: capturedPhoto.uri }}
                style={{ width: '100%', height: 144, borderRadius: 12, marginBottom: 16 }}
                resizeMode="cover"
                accessibilityLabel={t('Meal photo used for estimate')}
              />
            ) : null}

            {estimateInsight ? (
              <View className="mb-3 rounded-xl border border-brand/40 bg-tint-success px-4 py-3.5">
                <View className="flex-row items-center gap-2">
                  <AppIcon name="sparkle" size={16} tintColor={theme.brandOnSurface} />
                  <Text className="text-sm font-bold text-brand">{t('Coach Insight')}</Text>
                </View>
                <Text className="mt-1.5 text-sm leading-5 text-text-body">{estimateInsight}</Text>
              </View>
            ) : null}

            <DetectedItemsChips items={estimateItems} />

            <Text
              accessibilityRole="header"
              className="mb-2 text-xs font-semibold uppercase tracking-wider text-text-muted"
            >
              {t('Meal Slot')}
            </Text>
            <MealSlotPicker value={form.meal} onSelect={setMeal} />

            <View className="mb-4">
              <Text className="mb-1 text-xs font-semibold text-text-muted">
                {t('Item / Description')}
              </Text>
              <TextInput
                className={`rounded-xl border bg-card px-4 py-3 text-base text-text-primary ${
                  estimateConfidence === 'HIGH'
                    ? 'border-success'
                    : estimateConfidence === 'MEDIUM'
                      ? 'border-modify'
                      : estimateConfidence === 'LOW'
                        ? 'border-danger'
                        : 'border-brand/50'
                }`}
                placeholderTextColor={theme.textMuted}
                placeholder={t('Meal name')}
                accessibilityLabel={t('Meal name')}
                value={form.name}
                editable={!logMutation.isPending}
                onChangeText={update('name')}
              />
              {confidenceCopy ? (
                <Text
                  className={`mt-1.5 text-xs font-medium ${
                    estimateConfidence === 'HIGH'
                      ? 'text-brand'
                      : estimateConfidence === 'MEDIUM'
                        ? 'text-modify'
                        : 'text-danger'
                  }`}
                >
                  {confidenceCopy}
                </Text>
              ) : null}
            </View>

            <MacroRatioBar form={form} />

            <MacroFields
              form={form}
              themeMuted={theme.textMuted}
              editable={!logMutation.isPending}
              update={update}
            />

            {libraryNotice ? (
              <Text className="mb-3 text-xs text-modify">{libraryNotice}</Text>
            ) : null}
            {error ? (
              <Text accessibilityLiveRegion="polite" className="mb-3 text-xs text-danger">
                {error}
              </Text>
            ) : null}

            <Button
              className="mt-1"
              label={t('Save Meal for {label}', {
                label: saveMealDateLabel(selectedDateYmd, new Date(), timeZone),
              })}
              onPress={() => void onSubmit()}
              loading={logMutation.isPending}
              disabled={!quickLogHasContent(form)}
            />
            <Button
              variant="secondary"
              className="mt-2.5"
              label={t('Retake or change photo')}
              onPress={handleRetake}
              disabled={logMutation.isPending}
            />
            <Pressable
              accessibilityRole="button"
              className="mt-3 self-center py-2 active:opacity-70"
              onPress={clearEstimate}
              disabled={logMutation.isPending}
            >
              <Text className="text-xs font-semibold text-text-muted">{t('Clear estimate')}</Text>
            </Pressable>
          </View>
        ) : null}

        {mode === 'compose' ? (
          presentation === 'screen' ? (
            <View className="flex-1 items-center justify-center px-2 py-12">
              {capturedPhoto ? (
                <UnanalyzedPhoto uri={capturedPhoto.uri} />
              ) : (
                <View className="h-16 w-16 items-center justify-center rounded-full border border-border bg-card">
                  <AppIcon name="camera" size={26} tintColor={theme.brandOnSurface} />
                </View>
              )}
              <Text
                accessibilityRole="header"
                className="mt-5 text-xl font-semibold text-text-primary"
              >
                {t('Add a meal photo')}
              </Text>
              <Text className="mt-2 max-w-sm text-center text-sm leading-5 text-text-muted">
                {t('Coach will estimate the meal, then you can review every value before saving.')}
              </Text>
              {libraryNotice ? (
                <Text className="mt-4 text-center text-sm text-modify">{libraryNotice}</Text>
              ) : null}
              {error ? (
                <Text
                  accessibilityLiveRegion="polite"
                  className="mt-4 text-center text-sm text-danger"
                >
                  {error}
                </Text>
              ) : null}
              <View className="mt-6 w-full gap-2.5">
                {capturedPhoto ? (
                  <Button
                    label={t('Try again')}
                    disabled={logMutation.isPending}
                    onPress={() => void analyzeCapturedPhoto(capturedPhoto)}
                  />
                ) : null}
                <Button
                  variant={capturedPhoto ? 'secondary' : 'primary'}
                  label={
                    sourceMode === 'camera'
                      ? t('Take meal photo')
                      : sourceMode === 'library'
                        ? t('Choose meal photo')
                        : t('Choose photo source')
                  }
                  disabled={logMutation.isPending}
                  onPress={handleChoosePhotoSource}
                />
                <Button label={t('Cancel')} variant="secondary" onPress={handleClose} />
              </View>
            </View>
          ) : (
            <View>
              <View className="mb-4">
                <NutritionTargetsCard
                  day={dayNutrition}
                  isLoading={isNutritionLoading}
                  showHydration={false}
                  selectedDate={selectedDateYmd}
                  showDateHeader={true}
                  onPrevDate={handlePrevDate}
                  onNextDate={handleNextDate}
                  canGoNext={canGoNext}
                />
              </View>

              {/* Mode Selector Tabs — operation icons keep the modes visually distinct
                  from the rest of the sheet (tester feedback, CW-298). */}
              <View className="mb-4 flex-row rounded-xl border border-border bg-card p-1">
                {(
                  [
                    {
                      tab: 'quick',
                      label: t('Quick Log'),
                      icon: 'note-pencil',
                    },
                    {
                      tab: 'search',
                      label: t('Search Food'),
                      icon: 'magnifying-glass',
                      testID: 'log-meal-search-tab',
                    },
                    { tab: 'photo', label: t('Photo Log'), icon: 'camera' },
                  ] as const
                ).map(({ tab, label, icon, ...rest }) => {
                  const selected = composeTab === tab;
                  return (
                    <Pressable
                      key={tab}
                      {...('testID' in rest ? { testID: rest.testID } : {})}
                      accessibilityRole="tab"
                      accessibilityState={{ selected }}
                      onPress={() => {
                        if (savingRef.current) return;
                        hapticLight();
                        if (tab !== 'photo') photoRequestRef.current += 1;
                        setComposeTab(tab);
                      }}
                      className={`flex-1 flex-row items-center justify-center gap-1.5 rounded-lg py-2.5 ${
                        selected ? 'border border-brand/40 bg-surface' : ''
                      }`}
                    >
                      <AppIcon
                        name={icon}
                        size={14}
                        tintColor={selected ? theme.brandOnSurface : theme.textMuted}
                      />
                      <Text
                        className={`text-xs font-semibold ${
                          selected ? 'text-text-primary' : 'text-text-muted'
                        }`}
                      >
                        {label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {composeTab === 'search' ? (
                <View className="mb-4">
                  {/* Search bar & Scan Barcode trigger */}
                  <View className="mb-3 flex-row items-center gap-2">
                    <View className="flex-1 flex-row items-center rounded-xl border border-border-strong bg-card px-3 py-2.5">
                      <AppIcon name="magnifying-glass" size={16} tintColor={theme.textMuted} />
                      <TextInput
                        className="ml-2 flex-1 text-sm text-text-primary"
                        placeholder={t('Search food by name...')}
                        accessibilityLabel={t('Search food by name...')}
                        placeholderTextColor={theme.textMuted}
                        value={searchQuery}
                        onChangeText={setSearchQuery}
                        returnKeyType="search"
                        autoCapitalize="none"
                      />
                      {searchQuery ? (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={t('Clear search')}
                          onPress={() => setSearchQuery('')}
                          hitSlop={8}
                        >
                          <AppIcon name="x-circle" size={16} tintColor={theme.textMuted} />
                        </Pressable>
                      ) : null}
                    </View>

                    <Pressable
                      testID="log-meal-scan-barcode"
                      accessibilityRole="button"
                      accessibilityLabel={t('Scan barcode')}
                      onPress={openBarcodeScanner}
                      className="flex-row items-center gap-1.5 rounded-xl border border-brand bg-tint-success px-3.5 py-2.5 active:opacity-80"
                    >
                      <AppIcon name="barcode" size={18} tintColor={theme.brandOnSurface} />
                      <Text className="text-xs font-semibold text-brand">{t('Scan')}</Text>
                    </Pressable>
                  </View>

                  {/* Search Loading State */}
                  {isSearchingFood ? (
                    <View className="items-center justify-center py-8">
                      <Spinner size="small" />
                      <Text className="mt-2 text-xs font-medium text-text-muted">
                        {t('Searching global food database...')}
                      </Text>
                    </View>
                  ) : null}

                  {/* Search Error State */}
                  {searchError ? (
                    <View className="mb-3 rounded-xl border border-danger/40 bg-card p-3">
                      <Text className="text-xs text-danger">{searchError}</Text>
                    </View>
                  ) : null}

                  {/* Empty Search State */}
                  {!isSearchingFood &&
                  !searchError &&
                  searchQuery.trim().length >= 2 &&
                  searchResults.length === 0 ? (
                    <View className="items-center justify-center rounded-xl border border-border bg-card p-4 py-8">
                      <Text className="text-sm font-semibold text-text-primary">
                        {t('No foods found')}
                      </Text>
                      <Text className="mt-1 text-center text-xs text-text-muted">
                        {t(
                          'No results for "{searchQuery}". Try searching by a different name or scan the product barcode.',
                          { searchQuery },
                        )}
                      </Text>
                      <Button
                        label={t('Scan Product Barcode')}
                        variant="secondary"
                        className="mt-4"
                        onPress={openBarcodeScanner}
                      />
                    </View>
                  ) : null}

                  {/* Initial Prompt State */}
                  {!isSearchingFood &&
                  searchQuery.trim().length < 2 &&
                  searchResults.length === 0 ? (
                    <View className="items-center justify-center rounded-xl border border-border bg-card p-4 py-6">
                      <Text className="text-sm font-semibold text-text-primary">
                        {t('Search or Scan')}
                      </Text>
                      <Text className="mt-1 text-center text-xs text-text-muted">
                        {t('Type a food name above or tap Scan to use your camera for barcodes.')}
                      </Text>
                    </View>
                  ) : null}

                  {/* Search Results List — hidden while a new query is in flight so the
                        previous query's cards don't sit under the spinner. */}
                  {!isSearchingFood && searchResults.length > 0 ? (
                    <View>
                      <Text
                        accessibilityRole="header"
                        className="mb-2 text-xs font-semibold uppercase tracking-wider text-text-muted"
                      >
                        {t('Results ({count})', { count: searchResults.length })}
                      </Text>
                      {searchResults.map((item, idx) => (
                        <Pressable
                          key={`${item.name}-${item.barcode || idx}`}
                          accessibilityRole="button"
                          accessibilityLabel={t('Select {name}', { name: item.name })}
                          accessibilityValue={{
                            text: [
                              item.brand,
                              `${item.nutrients_per_100g?.calories_kcal ?? 0} ${t('kcal/100g')}`,
                            ]
                              .filter(Boolean)
                              .join(', '),
                          }}
                          className="mb-2.5 rounded-xl border border-border bg-card p-3.5 active:opacity-80"
                          onPress={() => openPortionCalculator(item)}
                        >
                          <View className="flex-row items-start justify-between">
                            <View className="flex-1 pr-2">
                              <Text className="text-sm font-bold text-text-primary">
                                {item.name}
                              </Text>
                              {item.brand ? (
                                <Text className="text-xs font-semibold text-brand">
                                  {item.brand}
                                </Text>
                              ) : null}
                              <Text className="mt-0.5 text-xs text-text-muted">
                                {item.serving_description ||
                                  (item.serving_size_g
                                    ? t('{serving_size_g}g serving', {
                                        serving_size_g: item.serving_size_g,
                                      })
                                    : t('100g base'))}
                              </Text>
                            </View>
                            <View className="items-end">
                              <Text className="text-sm font-extrabold text-text-primary">
                                {item.nutrients_per_100g?.calories_kcal ?? 0}{' '}
                                <Text className="text-xs font-normal text-text-muted">
                                  {t('kcal/100g')}
                                </Text>
                              </Text>
                            </View>
                          </View>

                          <View className="mt-2.5 flex-row items-center gap-2 border-t border-border/50 pt-2">
                            <Text className="rounded bg-macro-carbs/10 px-2 py-0.5 text-[11px] font-semibold text-macro-carbs">
                              {t('Carbs: {carbs_g}g', {
                                carbs_g: item.nutrients_per_100g?.carbs_g ?? 0,
                              })}
                            </Text>
                            <Text className="rounded bg-macro-protein/10 px-2 py-0.5 text-[11px] font-semibold text-macro-protein">
                              {t('Protein: {protein_g}g', {
                                protein_g: item.nutrients_per_100g?.protein_g ?? 0,
                              })}
                            </Text>
                            <Text className="rounded bg-macro-fat/10 px-2 py-0.5 text-[11px] font-semibold text-macro-fat">
                              {t('Fat: {fat_g}g', { fat_g: item.nutrients_per_100g?.fat_g ?? 0 })}
                            </Text>
                          </View>
                        </Pressable>
                      ))}
                    </View>
                  ) : null}
                </View>
              ) : composeTab === 'photo' ? (
                <View className="mb-4 items-center rounded-xl border border-border bg-card p-5">
                  {capturedPhoto ? (
                    <UnanalyzedPhoto uri={capturedPhoto.uri} className="mb-3" />
                  ) : (
                    <View className="mb-3 h-12 w-12 items-center justify-center rounded-full bg-border-strong">
                      <AppIcon name="camera" size={22} tintColor={theme.brandOnSurface} />
                    </View>
                  )}
                  <Text className="text-base font-bold text-text-primary">
                    {t('Photo Estimate with AI')}
                  </Text>
                  <Text className="mt-1 text-center text-xs leading-4 text-text-muted">
                    {t(
                      'Snap a meal photo or choose from library. Coach Watts will estimate the portion and macros.',
                    )}
                  </Text>
                  {libraryNotice ? (
                    <Text className="mt-3 text-center text-xs text-modify">{libraryNotice}</Text>
                  ) : null}
                  {error ? (
                    <Text
                      accessibilityLiveRegion="polite"
                      className="mt-3 text-center text-xs text-danger"
                    >
                      {error}
                    </Text>
                  ) : null}
                  {capturedPhoto ? (
                    <Button
                      label={t('Try again')}
                      className="mt-4 w-full"
                      disabled={logMutation.isPending}
                      onPress={() => void analyzeCapturedPhoto(capturedPhoto)}
                    />
                  ) : null}
                  <Button
                    variant={capturedPhoto ? 'secondary' : 'primary'}
                    label={t('Choose Photo Source')}
                    className={`w-full ${capturedPhoto ? 'mt-2.5' : 'mt-4'}`}
                    disabled={logMutation.isPending}
                    onPress={handleChoosePhotoSource}
                  />
                </View>
              ) : (
                <>
                  {historyItems.length > 0 ? (
                    <>
                      <Text
                        accessibilityRole="header"
                        className="mb-2 text-xs font-semibold uppercase tracking-wider text-text-muted"
                      >
                        {t('Your Recent Food History')}
                      </Text>
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        className="mb-4 flex-row"
                      >
                        <View className="flex-row gap-2">
                          {historyItems.map((item) => (
                            <Pressable
                              key={item.id}
                              accessibilityRole="button"
                              accessibilityLabel={t('Add {name}', { name: item.name })}
                              accessibilityValue={
                                item.calories > 0
                                  ? { text: t('{calories} kcal', { calories: item.calories }) }
                                  : undefined
                              }
                              className="flex-row items-center gap-1.5 rounded-full border border-border-strong bg-card px-3.5 py-2 active:opacity-80"
                              onPress={() => handleSelectHistoryItem(item)}
                            >
                              <Text className="text-sm">{item.emoji ?? '🍽️'}</Text>
                              <Text className="text-xs font-semibold text-text-primary">
                                {item.name}
                              </Text>
                              {item.calories > 0 ? (
                                <Text className="text-[11px] font-bold text-brand">
                                  {t('{calories} kcal', { calories: item.calories })}
                                </Text>
                              ) : null}
                              {item.count > 1 ? (
                                <View className="rounded bg-border-strong px-1.5 py-0.5">
                                  <Text className="text-[11px] font-bold text-text-muted">
                                    {t('{count}x', { count: item.count })}
                                  </Text>
                                </View>
                              ) : null}
                            </Pressable>
                          ))}
                        </View>
                      </ScrollView>
                    </>
                  ) : null}

                  <Text
                    accessibilityRole="header"
                    className="mb-2 text-xs font-semibold uppercase tracking-wider text-text-muted"
                  >
                    {t('Meal Slot')}
                  </Text>
                  <MealSlotPicker value={form.meal} onSelect={setMeal} />

                  <View className="mb-4">
                    <Text className="mb-1 text-xs font-semibold text-text-muted">
                      {t('Item / Description')}
                    </Text>
                    <TextInput
                      className="rounded-xl border border-border-control bg-card px-4 py-3 text-base text-text-primary"
                      placeholderTextColor={theme.textMuted}
                      placeholder={t('e.g. Banana, Greek yogurt, or custom meal')}
                      accessibilityLabel={t('Item / Description')}
                      value={form.name}
                      editable={!logMutation.isPending}
                      onChangeText={update('name')}
                    />
                  </View>

                  <Pressable
                    accessibilityRole="button"
                    className="mb-3 self-start py-1"
                    hitSlop={8}
                    accessibilityState={{ expanded: showMacros }}
                    onPress={() => {
                      hapticLight();
                      setShowMacros((prev) => !prev);
                    }}
                  >
                    <Text className="text-xs font-semibold text-brand">
                      {showMacros ? t('− Hide macro values') : t('+ Edit calories & macros')}
                    </Text>
                  </Pressable>

                  {showMacros ? (
                    <MacroFields
                      form={form}
                      themeMuted={theme.textMuted}
                      editable={!logMutation.isPending}
                      update={update}
                    />
                  ) : null}

                  {libraryNotice ? (
                    <Text className="mb-3 text-xs text-modify">{libraryNotice}</Text>
                  ) : null}
                  {error ? (
                    <Text accessibilityLiveRegion="polite" className="mb-3 text-xs text-danger">
                      {error}
                    </Text>
                  ) : null}
                </>
              )}
            </View>
          )
        ) : null}
      </ScrollView>

      {mode === 'compose' && composeTab === 'quick' && presentation === 'sheet' ? (
        <View className="border-t border-border bg-surface pt-3">
          <Button
            label={t('Save Meal for {label}', {
              label: saveMealDateLabel(selectedDateYmd, new Date(), timeZone),
            })}
            onPress={() => void onSubmit()}
            loading={logMutation.isPending}
            disabled={!quickLogHasContent(form)}
          />
        </View>
      ) : null}
    </>
  );

  if (presentation === 'screen') {
    // Screen presentation is the photo-analysis flow only — it renders no mode tabs, so
    // neither the scanner nor the portion calculator is reachable here.
    return (
      <SafeAreaView className="flex-1 bg-surface" edges={['top', 'bottom']}>
        <KeepScreenOpen active={logMutation.isPending} />
        <View ref={screenContainerRef} className="content-column flex-1 bg-surface px-6 pt-3">
          {content}
        </View>
      </SafeAreaView>
    );
  }

  return (
    <>
      <Modal
        visible={visible && modalStage === 'sheet'}
        animationType="slide"
        transparent
        onRequestClose={handleClose}
        onDismiss={completeModalTransition}
      >
        <SheetKeyboardView style={{ flex: 1, justifyContent: 'flex-end' }}>
          <Pressable
            accessible={false}
            className="absolute inset-0 bg-black/60"
            onPress={handleClose}
          />
          <SheetBody
            testID="log-meal-sheet"
            className="rounded-t-3xl bg-surface px-6 pb-10 pt-4"
            style={{ maxHeight: '88%', minHeight: 0, flexShrink: 1 }}
          >
            {content}
          </SheetBody>
        </SheetKeyboardView>
      </Modal>

      <BarcodeScannerModal
        visible={visible && modalStage === 'scanner'}
        onClose={() => transitionToModal('sheet')}
        onSelectFoodItem={(item) => {
          setSelectedSearchItem(item);
          transitionToModal('portion');
        }}
        onDismissed={completeModalTransition}
      />

      <PortionCalculatorModal
        visible={visible && modalStage === 'portion' && Boolean(selectedSearchItem)}
        item={selectedSearchItem}
        onClose={() => transitionToModal('sheet')}
        onDismissed={completeModalTransition}
        onApplyPortion={(formValues) => {
          setForm((prev) => ({ ...prev, ...formValues }));
          setShowMacros(true);
          setComposeTab('quick');
        }}
      />
    </>
  );
}
