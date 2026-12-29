/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md · designed-as-app */
import { useEffect, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';

import { friendlyError } from '@/src/api/errors';
import { Button } from '@/src/components/Button';
import { SheetBody } from '@/src/components/SheetBody';
import { applyHealthPrefill } from '@/src/features/log/applyHealthPrefill';
import { fetchHealthPrefill } from '@/src/features/log/healthPrefill';
import {
  clearedLogFields,
  convertWeightText,
  editedLogFields,
  emptyLogForm,
  formHasContent,
  logFormInvalidFields,
  logFormRangeError,
  toWellnessPayload,
} from '@/src/features/log/mapLogForm';
import { SleepDurationInput } from '@/src/features/log/SleepDurationInput';
import type { LogFormValues } from '@/src/features/log/types';
import { useSaveWellnessCheckin } from '@/src/features/log/useLog';
import { WeightInput } from '@/src/features/log/WeightInput';
import {
  getFatigueHelp,
  getMoodLabel,
  getSorenessHelp,
  getStressLabel,
} from '@/src/features/log/wellnessLabels';
import { WellnessScoreCard } from '@/src/features/log/WellnessScoreCard';
import type { WeightUnits } from '@/src/features/profile/types';
import { useAthleteDayAtPress, useAthleteToday } from '@/src/features/profile/useAthleteToday';
import { announceIfRepeated, useAnnounce } from '@/src/hooks/useAnnounce';
import { useKeyboardSheetInset } from '@/src/hooks/useKeyboardSheetInset';
import { useScrollToFocusedField } from '@/src/hooks/useScrollToFocusedField';
import { t } from '@/src/i18n';
import { hapticError, hapticLight, hapticSuccess } from '@/src/lib/haptics';
import { useThemeColors } from '@/src/theme/useThemeColors';

type SubjectiveKey = 'mood' | 'stress' | 'fatigue' | 'soreness';

const OFFLINE_SAVE_CLOSE_MS = 1600;

const FIELD_LABELS = { sleepHours: t('Sleep'), weight: t('Weight') } as const;

/** What an open form is about. It stays the same while the clock and the profile move on. */
type Draft = { id: number; date: string; units: WeightUnits; opened: LogFormValues };

interface WellnessCheckinSheetProps {
  day?: string;
  visible: boolean;
  onClose: () => void;
  initialValues?: LogFormValues;
  weightUnits?: WeightUnits;
  weightUnitLabel?: string;
}

export function WellnessCheckinSheet({
  day: selectedDay,
  visible,
  onClose,
  initialValues,
  weightUnits = 'Kilograms',
  weightUnitLabel = t('kg'),
}: WellnessCheckinSheetProps) {
  const theme = useThemeColors();
  const keyboardInset = useKeyboardSheetInset({ hasSafeArea: false });
  // The typed fields come last, and the shrunken sheet would leave them out of view.
  const { scrollRef, contentRef } = useScrollToFocusedField(keyboardInset);
  const saveMutation = useSaveWellnessCheckin();
  const wasVisibleRef = useRef(false);
  /** The open form, for work that ends after the profile arrived or the sheet closed. */
  const openFormRef = useRef({ id: 0, units: weightUnits });
  const offlineCloseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [values, setValues] = useState<LogFormValues>(initialValues ?? emptyLogForm());
  const today = useAthleteToday();
  const day = selectedDay ?? today;
  const dayAtPress = useAthleteDayAtPress();
  const [draft, setDraft] = useState<Draft>(() => ({
    id: 0,
    date: day,
    units: weightUnits,
    opened: initialValues ?? emptyLogForm(),
  }));
  const latestValues = useRef(values);
  useEffect(() => {
    latestValues.current = values;
  }, [values]);
  const [error, setError] = useState<string | null>(null);
  useAnnounce(error);
  const [queuedValues, setQueuedValues] = useState<LogFormValues | null>(null);
  // Any edit replaces the values, and has to be saved in turn.
  const saveNotice =
    queuedValues === values ? t('Saved offline — will sync when you’re back online.') : null;
  useAnnounce(saveNotice);
  const [healthBusy, setHealthBusy] = useState(false);
  const [healthHint, setHealthHint] = useState<string | null>(null);
  useAnnounce(healthHint);
  const [sleepAutoSynced, setSleepAutoSynced] = useState(false);
  const [weightAutoSynced, setWeightAutoSynced] = useState(false);

  // The profile can arrive after the form opened: keep the weight, restated in its unit.
  // Done while rendering, so the old number never shows next to the new unit.
  if (draft.units !== weightUnits) {
    const restate = (form: LogFormValues) => ({
      ...form,
      weight: convertWeightText(form.weight, draft.units, weightUnits),
    });
    setValues(restate(values));
    setDraft({ ...draft, units: weightUnits, opened: restate(draft.opened) });
  }

  useEffect(() => {
    if (visible !== wasVisibleRef.current) openFormRef.current.id += 1;
    openFormRef.current.units = weightUnits;
    if (visible && !wasVisibleRef.current) {
      const opened = initialValues ?? emptyLogForm();
      setValues(opened);
      setDraft({ id: openFormRef.current.id, date: day, units: weightUnits, opened });
      setError(null);
      setQueuedValues(null);
      setHealthBusy(false);
      setHealthHint(null);
      setSleepAutoSynced(false);
      setWeightAutoSynced(false);
    }
    wasVisibleRef.current = visible;
  }, [visible, initialValues, weightUnits, day]);

  useEffect(() => {
    return () => {
      if (offlineCloseTimer.current) clearTimeout(offlineCloseTimer.current);
    };
  }, []);

  const updateSubjective = (key: SubjectiveKey) => (next: number) => {
    setError(null);
    setValues((prev) => ({ ...prev, [key]: next }));
  };

  const updateField = (key: 'sleepHours' | 'weight' | 'notes') => (text: string) => {
    setError(null);
    if (key === 'sleepHours') setSleepAutoSynced(false);
    if (key === 'weight') setWeightAutoSynced(false);
    setValues((prev) => ({ ...prev, [key]: text }));
  };

  const whileThisFormIsOpen = () => {
    const formId = openFormRef.current.id;
    return () => openFormRef.current.id === formId;
  };

  const onPrefillFromHealth = async () => {
    hapticLight();
    setHealthBusy(true);
    setHealthHint(null);
    setError(null);
    const isSameForm = whileThisFormIsOpen();
    try {
      const prefill = await fetchHealthPrefill(draft.date);
      if (!isSameForm()) return;
      if (!prefill) {
        setHealthHint(t('No sleep or weight found in Health.'));
        return;
      }
      let sleepFilled = false;
      let weightFilled = false;
      setValues((prev) => {
        const next = applyHealthPrefill(prev, prefill, {
          weightUnit: openFormRef.current.units === 'Pounds' ? 'lb' : 'kg',
        });
        sleepFilled = !prev.sleepHours.trim() && Boolean(next.sleepHours);
        weightFilled = !prev.weight.trim() && Boolean(next.weight);
        return next;
      });
      if (sleepFilled) setSleepAutoSynced(true);
      if (weightFilled) setWeightAutoSynced(true);
      hapticSuccess();
      setHealthHint(t('Prefilled from Health'));
    } catch (err) {
      if (!isSameForm()) return;
      hapticError();
      setError(friendlyError(err, t('Could not read Health data')));
    } finally {
      if (isSameForm()) setHealthBusy(false);
    }
  };

  const cleared = clearedLogFields(values, draft.opened);
  const canSave = formHasContent(values) || Object.keys(cleared).length > 0;

  const onSave = async () => {
    if (!canSave) {
      hapticError();
      setError(t('Select at least one metric before saving.'));
      return;
    }
    const invalid = logFormInvalidFields(values);
    if (invalid.length > 0) {
      hapticError();
      setError(
        t('Enter a number for: {fields}.', {
          fields: invalid.map((field) => FIELD_LABELS[field]).join(', '),
        }),
      );
      return;
    }
    const edited = editedLogFields(values, draft.opened);
    if (!formHasContent(edited) && Object.keys(cleared).length === 0) {
      onClose();
      return;
    }
    const rangeError = logFormRangeError(edited, draft.units);
    if (rangeError) {
      hapticError();
      announceIfRepeated(rangeError, error);
      setError(rangeError);
      return;
    }
    setError(null);
    const isSameForm = whileThisFormIsOpen();
    try {
      const result = await saveMutation.mutateAsync({
        ...toWellnessPayload(edited, dayAtPress(), draft.units),
        ...cleared,
      });
      if (!isSameForm()) return;
      hapticSuccess();
      // The form can stay open for another edit, which then only holds what changed since.
      setDraft((prev) => ({
        ...prev,
        opened: {
          ...values,
          weight: convertWeightText(values.weight, draft.units, prev.units),
        },
      }));
      const isUnchanged = () => isSameForm() && latestValues.current === values;
      if (!isUnchanged()) return;
      if (result.queuedOffline) {
        setQueuedValues(values);
        if (offlineCloseTimer.current) clearTimeout(offlineCloseTimer.current);
        offlineCloseTimer.current = setTimeout(() => {
          offlineCloseTimer.current = null;
          if (isUnchanged()) onClose();
        }, OFFLINE_SAVE_CLOSE_MS);
        return;
      }
      onClose();
    } catch (err) {
      if (!isSameForm()) return;
      hapticError();
      setError(friendlyError(err, t('Save failed')));
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      {/* Backdrop is a sibling, not a parent: a Pressable ancestor of the ScrollView
          swallows drags that start on card content on Android (CW-620). */}
      <View className="flex-1 justify-end bg-black/60" style={{ paddingBottom: keyboardInset }}>
        <Pressable
          accessible={false}
          className="flex-1"
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={t('Dismiss')}
        />
        <SheetBody
          testID="wellness-checkin-sheet"
          className="rounded-t-3xl bg-surface px-6 pb-10 pt-4"
          // Shrinks above the keyboard; without it the save button runs out at the bottom.
          style={{ maxHeight: '85%', flexShrink: 1 }}
        >
          <View className="mb-4 h-1 w-10 self-center rounded-full bg-border-strong" />

          <View className="mb-2 flex-row items-center justify-between">
            <View>
              <Text accessibilityRole="header" className="text-xl font-bold text-text-primary">
                {t('Daily Wellness Check-in')}
              </Text>
              <Text className="text-xs text-text-muted">{t('Target completion < 20 seconds')}</Text>
            </View>

            <Pressable
              accessibilityRole="button"
              hitSlop={8}
              onPress={onClose}
              className="p-1 active:opacity-70"
            >
              <Text className="text-base font-semibold text-text-muted">{t('Cancel')}</Text>
            </Pressable>
          </View>

          <ScrollView ref={scrollRef} keyboardShouldPersistTaps="handled" className="flex-shrink">
            <View ref={contentRef} collapsable={false}>
              {/* Health Sync Trigger */}
              <Pressable
                accessibilityRole="button"
                hitSlop={{ top: 6, bottom: 6 }}
                accessibilityLabel={t('Prefill from Health')}
                className="mb-1 mt-2 self-start rounded-full border border-border bg-card px-3 py-1.5 active:opacity-70"
                disabled={healthBusy}
                onPress={() => void onPrefillFromHealth()}
              >
                <Text className="text-xs font-semibold text-brand">
                  {healthBusy ? t('Reading Health…') : t('⚡ Prefill from Health Sync')}
                </Text>
              </Pressable>
              {healthHint ? (
                <Text accessibilityLiveRegion="polite" className="mb-2 text-xs text-text-muted">
                  {healthHint}
                </Text>
              ) : null}

              <WellnessScoreCard
                label={t('Mood')}
                help={getMoodLabel(values.mood ?? 5)}
                value={values.mood}
                tintColor={theme.brandOnSurface}
                onChange={updateSubjective('mood')}
              />
              <WellnessScoreCard
                label={t('Stress')}
                help={getStressLabel(values.stress ?? 5)}
                value={values.stress}
                tintColor={theme.modifyOnSurface}
                onChange={updateSubjective('stress')}
              />
              <WellnessScoreCard
                label={t('Fatigue')}
                help={getFatigueHelp(values.fatigue ?? 5)}
                value={values.fatigue}
                tintColor={theme.textMuted}
                onChange={updateSubjective('fatigue')}
              />
              <WellnessScoreCard
                label={t('Soreness')}
                help={getSorenessHelp(values.soreness ?? 5)}
                value={values.soreness}
                tintColor={theme.dangerOnSurface}
                onChange={updateSubjective('soreness')}
              />

              {/* Remounted per form: both decide from the first value whether they show a field. */}
              <SleepDurationInput
                key={`sleep-${draft.id}`}
                value={values.sleepHours}
                isAutoSynced={sleepAutoSynced}
                onChangeText={updateField('sleepHours')}
              />

              <WeightInput
                key={`weight-${draft.id}`}
                value={values.weight}
                unitLabel={weightUnitLabel}
                isAutoSynced={weightAutoSynced}
                onChangeText={updateField('weight')}
              />

              {error ? (
                <Text accessibilityLiveRegion="polite" className="mt-3 text-xs text-danger">
                  {error}
                </Text>
              ) : null}
              {saveNotice ? (
                <Text
                  accessibilityLiveRegion="polite"
                  testID="wellness-checkin-saved"
                  className="mt-3 text-xs text-brand"
                >
                  {saveNotice}
                </Text>
              ) : null}
            </View>
          </ScrollView>

          {/* Sticky CTA — stays in the a11y tree / viewport for Maestro (Modal ScrollView is opaque to scrollUntilVisible). */}
          <Button
            testID="wellness-checkin-save"
            className="mt-4"
            label={t('Save Check-in')}
            onPress={() => void onSave()}
            loading={saveMutation.isPending}
            disabled={!canSave || saveNotice != null}
          />
        </SheetBody>
      </View>
    </Modal>
  );
}
