/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md · designed-as-app */
import { useAnnounce } from '@/src/hooks/useAnnounce';
import { useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import type { ScrollViewInstance } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/src/components/Button';
import { useKeyboardSheetInset } from '@/src/hooks/useKeyboardSheetInset';
import type { AdHocWorkoutRequest } from '@/src/features/today/adHocApi';
import { validateAdHocForm } from '@/src/features/today/adHocForm';
import { PAGE_SHEET_EDGES } from '@/src/lib/pageSheetEdges';
import { useThemeColors } from '@/src/theme/useThemeColors';
import { t, tTerm } from '@/src/i18n';

const ACTIVITY_OPTIONS: { label: string; value: AdHocWorkoutRequest['type'] }[] = [
  { label: t('Cycling'), value: 'Ride' },
  { label: t('Running'), value: 'Run' },
  { label: t('Swimming'), value: 'Swim' },
  { label: t('Strength'), value: 'WeightTraining' },
];

const INTENSITY_OPTIONS: AdHocWorkoutRequest['intensity'][] = [
  'Recovery',
  'Endurance',
  'Tempo',
  'Threshold',
  'VO2Max',
  'Anaerobic',
];

const DEFAULT_FORM: AdHocWorkoutRequest = {
  type: 'Ride',
  durationMinutes: 60,
  intensity: 'Endurance',
  notes: '',
};

function ChipRow<T extends string>({
  options,
  value,
  onChange,
  labelFor,
}: {
  options: T[];
  value: T;
  onChange: (next: T) => void;
  labelFor?: (option: T) => string;
}) {
  return (
    <View className="mt-2 flex-row flex-wrap gap-2">
      {options.map((option) => {
        const selected = option === value;
        return (
          <Pressable
            key={option}
            onPress={() => onChange(option)}
            accessibilityRole="radio"
            accessibilityState={{ checked: value === option }}
            className={`rounded-full px-3 py-1.5 ${
              selected ? 'bg-brand-action' : 'border border-border-strong bg-card'
            }`}
          >
            <Text
              className={`text-xs font-semibold ${selected ? 'text-on-brand' : 'text-text-body'}`}
            >
              {labelFor ? labelFor(option) : option}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function CreateAdHocWorkoutSheet({
  visible,
  submitting = false,
  error = null,
  onClose,
  onSubmit,
}: {
  visible: boolean;
  submitting?: boolean;
  error?: string | null;
  onClose: () => void;
  onSubmit: (payload: AdHocWorkoutRequest) => void;
}) {
  const theme = useThemeColors();
  const keyboardInset = useKeyboardSheetInset();
  const scrollRef = useRef<ScrollViewInstance>(null);
  const [form, setForm] = useState<AdHocWorkoutRequest>(DEFAULT_FORM);
  const [durationText, setDurationText] = useState('60');
  const [formError, setFormError] = useState<string | null>(null);

  useAnnounce(error);
  useAnnounce(formError);
  // Closing drops the form, except while a request can still fail or after it did.
  const close = () => {
    if (!submitting && !error) {
      setForm(DEFAULT_FORM);
      setDurationText('60');
    }
    setFormError(null);
    onClose();
  };
  const closeLabel = submitting ? t('Close') : t('Cancel');

  const submit = () => {
    const result = validateAdHocForm({
      type: form.type,
      durationText,
      intensity: form.intensity,
      notes: form.notes ?? '',
    });
    if (!result.ok) {
      setFormError(result.error);
      return;
    }
    setFormError(null);
    onSubmit(result.payload);
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={close}
    >
      <SafeAreaView className="flex-1 bg-surface" edges={PAGE_SHEET_EDGES}>
        {/* The notes field sits at the end of the scroll content and the footer is pinned, so
            both are covered by the keyboard without this. Both KeyboardAvoidingView and
            useKeyboardOverlap under-measure inside a pageSheet (window vs screen coords),
            so use the anchored-container hook — see src/hooks/useKeyboardSheetInset.ts. */}
        <View className="flex-1" style={{ paddingBottom: keyboardInset }}>
          <View className="flex-row items-start justify-between border-b border-border px-5 py-4">
            <View className="min-w-0 flex-1 pr-3">
              <Text accessibilityRole="header" className="text-xl font-semibold text-text-primary">
                {t('Generate Ad-Hoc Workout')}
              </Text>
              <Text className="mt-1 text-sm leading-5 text-text-muted">
                {t('Create a custom workout for today instantly.')}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              onPress={close}
              className="active:opacity-70"
              hitSlop={8}
            >
              <Text className="text-sm font-semibold text-brand">{closeLabel}</Text>
            </Pressable>
          </View>

          <ScrollView
            ref={scrollRef}
            className="flex-1"
            contentContainerClassName="content-column px-5 pb-10 pt-5"
            keyboardShouldPersistTaps="handled"
          >
            <Text
              accessibilityRole="header"
              className="text-xs font-semibold uppercase tracking-wide text-text-muted"
            >
              {t('Activity Type')}
            </Text>
            <Text className="mt-1 text-sm text-text-muted">
              {t('What kind of session is this?')}
            </Text>
            <ChipRow
              options={ACTIVITY_OPTIONS.map((o) => o.value)}
              value={form.type}
              onChange={(type) => setForm((prev) => ({ ...prev, type }))}
              labelFor={(value) => ACTIVITY_OPTIONS.find((o) => o.value === value)?.label ?? value}
            />

            <Text
              accessibilityRole="header"
              className="mt-5 text-xs font-semibold uppercase tracking-wide text-text-muted"
            >
              {t('Duration')}
            </Text>
            <Text className="mt-1 text-sm text-text-muted">{t('Target time in minutes')}</Text>
            <TextInput
              className="mt-2 rounded-xl border border-border-control bg-card px-3 py-3 text-base text-text-primary"
              keyboardType="number-pad"
              value={durationText}
              onChangeText={setDurationText}
              editable={!submitting}
              placeholder="60"
              accessibilityLabel={t('Target time in minutes')}
              placeholderTextColor={theme.textMuted}
            />

            <Text
              accessibilityRole="header"
              className="mt-5 text-xs font-semibold uppercase tracking-wide text-text-muted"
            >
              {t('Intensity')}
            </Text>
            <Text className="mt-1 text-sm text-text-muted">
              {t('Effort level for the session')}
            </Text>
            <ChipRow
              options={INTENSITY_OPTIONS}
              value={form.intensity}
              onChange={(intensity) => setForm((prev) => ({ ...prev, intensity }))}
              labelFor={tTerm}
            />

            <Text
              accessibilityRole="header"
              className="mt-5 text-xs font-semibold uppercase tracking-wide text-text-muted"
            >
              {t('Instructions / Focus')}
            </Text>
            <Text className="mt-1 text-sm text-text-muted">
              {t('Any specific intervals or goals?')}
            </Text>
            <TextInput
              className="mt-2 min-h-[100px] rounded-xl border border-border-control bg-card px-3 py-3 text-base text-text-primary"
              multiline
              textAlignVertical="top"
              value={form.notes}
              accessibilityLabel={t('Instructions / Focus')}
              onChangeText={(notes) => setForm((prev) => ({ ...prev, notes }))}
              // KeyboardAvoidingView shrinks the scroll area but does not scroll the focused
              // field into view; this is the last field, so pin it to the end.
              onFocus={() =>
                requestAnimationFrame(() => scrollRef.current?.scrollToEnd({ animated: true }))
              }
              editable={!submitting}
              placeholder={t("e.g. 'Focus on high cadence', 'Hill repeats', 'Upper body focus'")}
              placeholderTextColor={theme.textMuted}
            />

            {formError ? (
              <Text accessibilityLiveRegion="polite" className="mt-3 text-sm text-danger">
                {formError}
              </Text>
            ) : null}
          </ScrollView>

          <View className="border-t border-border">
            <View className="content-column gap-3 px-5 py-4">
              {error ? (
                <Text accessibilityLiveRegion="polite" className="text-sm leading-5 text-danger">
                  {error}
                </Text>
              ) : null}
              <Button label={t('Generate Workout')} onPress={submit} loading={submitting} />
              <Button variant="secondary" label={closeLabel} onPress={close} />
            </View>
          </View>
        </View>
      </SafeAreaView>
    </Modal>
  );
}
