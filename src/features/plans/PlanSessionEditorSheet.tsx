/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md · designed-as-app
 * pre-emit critique: P4 H4 E5 S4 R5 V4 — sheet form, chip rows, shared create/edit
 */
import { useState } from 'react';
import { Text, TextInput, View } from 'react-native';

import { httpStatus, refusalMessage } from '@/src/api/errors';
import { AnimatedPressable } from '@/src/components/AnimatedPressable';
import { BottomSheet } from '@/src/components/BottomSheet';
import { Button } from '@/src/components/Button';
import { fetchPlannedWorkout } from '@/src/features/activity/api';
import { localDateKey } from '@/src/lib/date';
import { announceIfRepeated, useAnnounce } from '@/src/hooks/useAnnounce';
import { t } from '@/src/i18n';
import { hapticError, hapticLight, hapticSuccess } from '@/src/lib/haptics';
import { useThemeColors } from '@/src/theme/useThemeColors';

import { formatDayChipLabel } from './formatPlanCopy';
import {
  buildSessionEditorPatch,
  emptySessionEditorForm,
  type SessionEditorForm,
  sessionEditorFormFromValues,
  sessionSportChoices,
  sessionSportLabel,
  validateSessionEditorForm,
} from './sessionEditor';
import { useCreatePlannedWorkoutMutation, usePatchPlannedWorkoutMutation } from './usePlans';

type CreateMode = {
  mode: 'create';
  dateKey: string;
  weekDayKeys: string[];
  trainingWeekId?: string;
};

type EditMode = {
  mode: 'edit';
  plannedId: string;
  dateKey: string;
  title: string;
  type?: string | null;
  durationSec?: number | null;
  tss?: number | null;
  description?: string | null;
  weekDayKeys?: string[];
};

type Props = {
  visible: boolean;
  onClose: () => void;
  context: CreateMode | EditMode | null;
};

function Field({
  label,
  disabled,
  value,
  onChangeText,
  placeholder,
  keyboardType,
  multiline,
  testID,
  error,
}: {
  label: string;
  disabled: boolean;
  value: string;
  onChangeText: (v: string) => void;
  placeholder?: string;
  keyboardType?: 'default' | 'number-pad' | 'decimal-pad';
  multiline?: boolean;
  testID?: string;
  error?: string;
}) {
  const theme = useThemeColors();
  return (
    <View className="mb-3">
      <Text className="mb-1 text-sm font-medium text-text-muted">{label}</Text>
      <TextInput
        editable={!disabled}
        testID={testID}
        accessibilityLabel={label}
        className={`rounded-xl border bg-card px-3 py-2.5 text-text-primary ${
          multiline ? 'min-h-[72px]' : ''
        } ${error ? 'border-danger' : 'border-border-control'}`}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={theme.textMuted}
        keyboardType={keyboardType}
        multiline={multiline}
      />
      {error ? (
        <Text accessibilityLiveRegion="polite" className="mt-1 text-xs text-danger">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const sentence = (errors: Record<string, string | undefined>) =>
  Object.values(errors).filter(Boolean).join(' ') || null;

function EditorBody({ context, onClose }: { context: CreateMode | EditMode; onClose: () => void }) {
  const createMutation = useCreatePlannedWorkoutMutation();
  const patchMutation = usePatchPlannedWorkoutMutation();
  const [initial] = useState<SessionEditorForm>(() =>
    context.mode === 'create'
      ? emptySessionEditorForm(context.dateKey)
      : sessionEditorFormFromValues(context),
  );
  const [form, setForm] = useState<SessionEditorForm>(initial);
  /** The day the workout is moved from. Someone else can move it while this form is open. */
  const [baseline, setBaseline] = useState(initial);
  const [checking, setChecking] = useState(false);
  const sportChoices = sessionSportChoices(initial.type);
  const [fieldErrors, setFieldErrors] = useState<
    Partial<Record<'title' | 'type' | 'durationMinutes' | 'dateKey' | 'tss', string>>
  >({});
  const [error, setError] = useState<string | null>(null);
  useAnnounce(error);
  const fieldErrorText = sentence(fieldErrors);
  useAnnounce(fieldErrorText);

  const weekDays =
    context.mode === 'create'
      ? context.weekDayKeys
      : (context.weekDayKeys ?? (context.dateKey ? [context.dateKey] : []));
  const busy = checking || createMutation.isPending || patchMutation.isPending;

  const setType = (type: string) => {
    hapticLight();
    setForm((prev) => ({ ...prev, type }));
    setFieldErrors((prev) => ({ ...prev, type: undefined }));
  };

  const onSave = async () => {
    // In edit mode a session may be stored with no sport at all — don't force the athlete
    // to invent one (and don't block a title fix) just to save (CW-487).
    const result = validateSessionEditorForm(form, {
      requireType: context.mode === 'create',
      initial,
    });
    if (!result.ok) {
      announceIfRepeated(sentence(result.fieldErrors) ?? '', fieldErrorText);
      setFieldErrors(result.fieldErrors);
      return;
    }
    setFieldErrors({});
    setError(null);
    try {
      if (context.mode === 'create') {
        await createMutation.mutateAsync({
          date: result.payload.dateKey,
          title: result.payload.title,
          type: result.payload.type,
          durationSec: result.payload.durationSec,
          tss: result.payload.tss,
          description: result.payload.description,
          trainingWeekId: context.trainingWeekId,
        });
      } else {
        // Sparse patch: only fields the athlete saw and changed (CW-486).
        const input = buildSessionEditorPatch(baseline, result.payload);
        if (Object.keys(input).length === 0) {
          onClose();
          return;
        }
        await patchMutation.mutateAsync({
          id: context.plannedId,
          input: input.date ? { ...input, sourceDate: baseline.dateKey } : input,
        });
      }
      hapticSuccess();
      onClose();
    } catch (err) {
      hapticError();
      setError(refusalMessage(err, t('Could not save session')));
      if (context.mode === 'edit' && httpStatus(err) === 409) {
        setChecking(true);
        const stored = await fetchPlannedWorkout(context.plannedId).catch(() => null);
        const dateKey = localDateKey(stored?.date as string | undefined);
        if (stored && dateKey) {
          const latest = sessionEditorFormFromValues({ ...context, ...stored, dateKey });
          // Only rebase fields we tried to save. A concurrent change to an untouched field must survive.
          const edited = buildSessionEditorPatch(initial, result.payload);
          setBaseline({
            ...initial,
            dateKey,
            ...(edited.title !== undefined && { title: latest.title }),
            ...(edited.type !== undefined && { type: latest.type }),
            ...(edited.description !== undefined && { description: latest.description }),
            ...(edited.durationSec !== undefined && { durationMinutes: latest.durationMinutes }),
            ...(edited.tss !== undefined && { tss: latest.tss }),
          });
        }
        setChecking(false);
      }
    }
  };

  return (
    <>
      <Text accessibilityRole="header" className="mb-1 text-lg font-semibold text-text-primary">
        {context.mode === 'create' ? t('Add session') : t('Edit session')}
      </Text>
      <Text className="mb-3 text-sm text-text-muted">
        {t('Title, sport, and duration are required.')}
      </Text>

      {weekDays.length > 1 ? (
        <View className="mb-3">
          <Text className="mb-1 text-sm font-medium text-text-muted">{t('Day')}</Text>
          <View className="flex-row flex-wrap gap-2" testID="plan-session-editor-day">
            {weekDays.map((day) => {
              const selected = form.dateKey === day;
              return (
                <AnimatedPressable
                  disabled={busy}
                  key={day}
                  hitSlop={8}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  accessibilityLabel={formatDayChipLabel(day)}
                  className={`rounded-xl border px-3 py-2 ${
                    selected ? 'border-brand bg-brand/10' : 'border-border bg-card'
                  }`}
                  onPress={() => {
                    hapticLight();
                    setForm((prev) => ({ ...prev, dateKey: day }));
                  }}
                >
                  <Text
                    className={`text-xs font-semibold ${
                      selected ? 'text-brand' : 'text-text-muted'
                    }`}
                  >
                    {formatDayChipLabel(day)}
                  </Text>
                </AnimatedPressable>
              );
            })}
          </View>
          {fieldErrors.dateKey ? (
            <Text accessibilityLiveRegion="polite" className="mt-1 text-xs text-danger">
              {fieldErrors.dateKey}
            </Text>
          ) : null}
        </View>
      ) : null}

      <Field
        disabled={busy}
        label={t('Title')}
        value={form.title}
        onChangeText={(title) => {
          setForm((prev) => ({ ...prev, title }));
          setFieldErrors((prev) => ({ ...prev, title: undefined }));
        }}
        placeholder={t('e.g. Club ride')}
        testID="plan-session-editor-title"
        error={fieldErrors.title}
      />

      <Text className="mb-1 text-sm font-medium text-text-muted">{t('Sport')}</Text>
      <View className="mb-3 flex-row flex-wrap gap-2" testID="plan-session-editor-type">
        {sportChoices.map((option) => {
          const selected = form.type === option.value;
          return (
            <AnimatedPressable
              disabled={busy}
              key={option.value}
              hitSlop={8}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              accessibilityLabel={option.label}
              className={`rounded-xl border px-3 py-2 ${
                selected ? 'border-brand bg-brand/10' : 'border-border bg-card'
              }`}
              onPress={() => setType(option.value)}
            >
              <Text
                className={`text-xs font-semibold ${selected ? 'text-brand' : 'text-text-muted'}`}
              >
                {option.label}
              </Text>
            </AnimatedPressable>
          );
        })}
      </View>
      {sportChoices.some((choice) => choice.preserved) ? (
        <Text className="mb-2 text-xs text-text-muted" testID="plan-session-editor-type-preserved">
          {t('Saved as {label} — kept unless you pick another sport.', {
            label: sessionSportLabel(initial.type),
          })}
        </Text>
      ) : null}
      {fieldErrors.type ? (
        <Text accessibilityLiveRegion="polite" className="mb-2 text-xs text-danger">
          {fieldErrors.type}
        </Text>
      ) : null}

      <View className="flex-row gap-2">
        <View className="flex-1">
          <Field
            disabled={busy}
            label={t('Duration (min)')}
            value={form.durationMinutes}
            onChangeText={(durationMinutes) => {
              setForm((prev) => ({ ...prev, durationMinutes }));
              setFieldErrors((prev) => ({ ...prev, durationMinutes: undefined }));
            }}
            keyboardType="number-pad"
            testID="plan-session-editor-duration"
            error={fieldErrors.durationMinutes}
          />
        </View>
        <View className="flex-1">
          <Field
            disabled={busy}
            label={t('TSS (optional)')}
            value={form.tss}
            onChangeText={(tss) => {
              setForm((prev) => ({ ...prev, tss }));
              setFieldErrors((prev) => ({ ...prev, tss: undefined }));
            }}
            keyboardType="number-pad"
            testID="plan-session-editor-tss"
            error={fieldErrors.tss}
          />
        </View>
      </View>

      <Field
        disabled={busy}
        label={t('Description (optional)')}
        value={form.description}
        onChangeText={(description) => setForm((prev) => ({ ...prev, description }))}
        multiline
        testID="plan-session-editor-description"
      />

      {error ? (
        <Text
          accessibilityLiveRegion="polite"
          className="mb-2 text-sm text-danger"
          testID="plan-session-editor-error"
        >
          {error}
        </Text>
      ) : null}

      <Button
        label={t('Save')}
        testID="plan-session-editor-save"
        loading={busy}
        disabled={busy}
        onPress={() => void onSave()}
      />
      <View className="mt-2">
        <Button label={t('Cancel')} variant="secondary" disabled={busy} onPress={onClose} />
      </View>
    </>
  );
}

export function PlanSessionEditorSheet({ visible, onClose, context }: Props) {
  return (
    <BottomSheet
      visible={visible && context != null}
      onClose={onClose}
      keyboard
      testID="plan-session-editor-sheet"
    >
      {context ? (
        <EditorBody
          key={
            context.mode === 'create' ? `create:${context.dateKey}` : `edit:${context.plannedId}`
          }
          context={context}
          onClose={onClose}
        />
      ) : null}
    </BottomSheet>
  );
}
