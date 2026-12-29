/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md · designed-as-app
 * Web EventGoalWizard parity: type → events (EVENT) → configure → POST /api/goals
 */
import { type Href, router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Text, TextInput, View } from 'react-native';

import { friendlyError, refusalMessage } from '@/src/api/errors';
import { AnimatedPressable } from '@/src/components/AnimatedPressable';
import { AppIcon } from '@/src/components/AppIcon';
import { Button } from '@/src/components/Button';
import { DateYmdField } from '@/src/components/DateYmdField';
import { fieldBorder } from '@/src/components/FieldError';
import { Skeleton } from '@/src/components/Skeleton';
import { eventTypeLabel } from '@/src/features/events/mapEvents';
import { useEventsListQuery } from '@/src/features/events/useEvents';
import { weightUnitLabel } from '@/src/features/profile/mapProfile';
import { useAthleteDayAtPress, useAthleteToday } from '@/src/features/profile/useAthleteToday';
import { useAthleteProfileQuery } from '@/src/features/profile/useProfile';
import { thresholdPaceHelperText } from '@/src/features/sports/mapSports';
import { announceIfRepeated, useAnnounce } from '@/src/hooks/useAnnounce';
import { useFormSave } from '@/src/hooks/useFormSave';
import { dateLocale, t, tn, tTerm } from '@/src/i18n';
import { localDateFromYmd } from '@/src/lib/date';
import { hapticError, hapticLight, hapticSuccess } from '@/src/lib/haptics';
import { APP_HREFS } from '@/src/linking/appHrefs';
import { useThemeColors } from '@/src/theme/useThemeColors';

import {
  applyPrimaryEventToForm,
  buildEventGoalWizardInput,
  CONSISTENCY_METRICS,
  convertGoalValues,
  emptyEventGoalWizardForm,
  EVENT_SUBTYPES,
  type EventGoalWizardForm,
  GOAL_TYPE_OPTIONS,
  type GoalFormError,
  goalMetricLabel,
  goalPaceUnit,
  isPaceMetric,
  mapApiEventForWizard,
  PERFORMANCE_METRICS,
  PRIORITY_OPTIONS,
  sortEventsForGoalWizard,
  STORED_GOAL_UNITS,
  toggleEventId,
  validateEventGoalWizardForm,
} from './eventGoalWizardModel';
import { goalTypeIcon } from './mapGoals';
import type { GoalApi, GoalType } from './types';
import { useCreateGoalMutation } from './useGoals';

type Step = 'type' | 'events' | 'configure';

type Props = {
  testID?: string;
  /** Called after successful create (host navigates). */
  onCreated: (goal: GoalApi) => void | Promise<void>;
  /**
   * Create-event action for empty EVENT list.
   * `undefined` → default to Events → New.
   * `null` → hide button (e.g. activation, before app shell is open).
   */
  onCreateEvent?: (() => void) | null;
};

function Chip({
  label,
  selected,
  onPress,
  testID,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  testID?: string;
}) {
  return (
    <AnimatedPressable
      testID={testID}
      onPress={onPress}
      hitSlop={6}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      className={`rounded-xl border px-3 py-2 ${
        selected ? 'border-brand bg-brand/15' : 'border-border bg-card'
      }`}
    >
      <Text className={`text-sm font-semibold ${selected ? 'text-brand' : 'text-text-primary'}`}>
        {label}
      </Text>
    </AnimatedPressable>
  );
}

export function EventGoalWizard({ testID = 'event-goal-wizard', onCreated, onCreateEvent }: Props) {
  const theme = useThemeColors();
  const createGoal = useCreateGoalMutation();
  const [step, setStep] = useState<Step>('type');
  const [form, setForm] = useState<EventGoalWizardForm>(() => emptyEventGoalWizardForm());
  const { save, message } = useFormSave();
  const [error, setError] = useState<GoalFormError | null>(null);
  useAnnounce(error?.message);
  const errorAt = (field: NonNullable<GoalFormError['field']>) =>
    error?.field === field ? error.message : null;

  const { weightUnits, distanceUnits } = useAthleteProfileQuery().data ?? STORED_GOAL_UNITS;
  const units = { weightUnits, distanceUnits };
  const [typedUnits, setTypedUnits] = useState(units);
  if (weightUnits !== typedUnits.weightUnits || distanceUnits !== typedUnits.distanceUnits) {
    setTypedUnits(units);
    setForm(convertGoalValues(form, typedUnits, units));
  }

  const eventsQuery = useEventsListQuery({ enabled: form.type === 'EVENT' || step === 'events' });
  const { refetch: refetchEvents } = eventsQuery;
  const todayKey = useAthleteToday();
  const dayAtPress = useAthleteDayAtPress();
  /** Activation cannot open Events → New; allow title/date stub when calendar is empty. */
  const allowEventDataStub = onCreateEvent === null;

  const selectableEvents = useMemo(() => {
    const raw = eventsQuery.data ?? [];
    const mapped = raw
      .map(mapApiEventForWizard)
      .filter((e): e is NonNullable<typeof e> => e != null);
    return sortEventsForGoalWizard(mapped, todayKey);
  }, [eventsQuery.data, todayKey]);

  useEffect(() => {
    if (step === 'events') void refetchEvents();
  }, [step, refetchEvents]);

  const patchForm = (partial: Partial<EventGoalWizardForm>) => {
    setError(null);
    setForm((prev) => ({ ...prev, ...partial }));
  };

  const pickType = (type: GoalType) => {
    hapticLight();
    setError(null);
    const next = emptyEventGoalWizardForm(type);
    setForm(next);
    if (type === 'EVENT') {
      setStep('events');
    } else {
      setStep('configure');
    }
  };

  const onToggleEvent = (id: string) => {
    hapticLight();
    setForm((prev) => {
      const eventIds = toggleEventId(prev.eventIds, id);
      return applyPrimaryEventToForm(prev, selectableEvents, eventIds);
    });
  };

  const continueFromEvents = () => {
    hapticLight();
    setError(null);
    setStep('configure');
  };

  /** For a race that is not among the events: the server creates it with the goal. */
  const continueWithoutEvent = () => {
    setForm((prev) => applyPrimaryEventToForm(prev, selectableEvents, []));
    continueFromEvents();
  };

  const openCreateEvent = () => {
    hapticLight();
    if (onCreateEvent) onCreateEvent();
    else router.push(APP_HREFS.eventsNew as Href);
  };

  const weightUnit = weightUnitLabel(weightUnits);
  const paceInput = isPaceMetric(form.metric);

  const onSubmit = async () => {
    const validation = validateEventGoalWizardForm(form, {
      allowEventDataStub,
      today: dayAtPress(),
      units,
    });
    if (validation) {
      hapticError();
      announceIfRepeated(validation.message, error?.message ?? null);
      setError(validation);
      return;
    }
    setError(null);
    try {
      await save(
        () => createGoal.mutateAsync(buildEventGoalWizardInput(form, selectableEvents, units)),
        async (goal) => {
          hapticSuccess();
          await onCreated(goal);
        },
      );
    } catch (err) {
      hapticError();
      setError({ message: refusalMessage(err, t('Could not create goal')) });
    }
  };

  if (message)
    return (
      <Text accessibilityLiveRegion="polite" className="p-6 text-text-primary">
        {message}
      </Text>
    );
  return (
    <View testID={testID} className="gap-4">
      {step === 'type' ? (
        <>
          <Text accessibilityRole="header" className="text-base font-semibold text-text-primary">
            {t('What are you training for?')}
          </Text>
          <View className="flex-row flex-wrap gap-2">
            {GOAL_TYPE_OPTIONS.map((opt) => (
              <AnimatedPressable
                key={opt.id}
                testID={`goal-wizard-type-${opt.id}`}
                onPress={() => pickType(opt.id)}
                accessibilityRole="button"
                className="w-[48%] rounded-xl border border-border bg-card p-3"
              >
                <View className="mb-2 h-9 w-9 items-center justify-center rounded-lg border border-border bg-card">
                  <AppIcon name={goalTypeIcon(opt.id)} size={18} tintColor={theme.brandOnSurface} />
                </View>
                <Text className="text-sm font-semibold text-text-primary">{opt.label}</Text>
                <Text className="mt-1 text-xs leading-snug text-text-muted">{opt.description}</Text>
              </AnimatedPressable>
            ))}
          </View>
        </>
      ) : null}

      {step === 'events' ? (
        <>
          <AnimatedPressable
            hitSlop={8}
            onPress={() => {
              hapticLight();
              setStep('type');
            }}
            accessibilityRole="button"
            className="self-start"
            testID="goal-wizard-back-type"
          >
            <Text className="text-sm font-semibold text-brand">{t('← Goal type')}</Text>
          </AnimatedPressable>
          <Text accessibilityRole="header" className="text-base font-semibold text-text-primary">
            {t('Select your target event')}
          </Text>
          <Text className="text-sm text-text-muted">
            {t('Choose one or more upcoming events. The last selected becomes the primary date.')}
          </Text>

          {eventsQuery.isLoading && selectableEvents.length === 0 ? (
            <View className="gap-2">
              <Skeleton className="h-16 rounded-xl" />
              <Skeleton className="h-16 rounded-xl" />
            </View>
          ) : null}

          {eventsQuery.isError && selectableEvents.length === 0 && !eventsQuery.isLoading ? (
            <View
              testID="goal-wizard-events-error"
              className="gap-3 rounded-xl border border-danger/40 bg-tint-error p-4"
            >
              <Text className="text-sm text-danger">
                {friendlyError(eventsQuery.error, t('Could not load events'))}
              </Text>
              <Button
                label={t('Retry')}
                variant="secondary"
                testID="goal-wizard-events-retry"
                onPress={() => {
                  hapticLight();
                  void refetchEvents();
                }}
              />
            </View>
          ) : null}

          {!eventsQuery.isError && selectableEvents.length === 0 && !eventsQuery.isLoading ? (
            <View className="gap-3 rounded-xl border border-border bg-card p-4">
              <Text className="text-sm text-text-muted">
                {allowEventDataStub
                  ? t(
                      'No calendar events yet. Continue with a race date and title — we’ll create the linked event with your goal. You can attach a real race later from Goals.',
                    )
                  : t('No events yet. Create a race or life event first, then return here.')}
              </Text>
              {allowEventDataStub ? (
                <Button
                  label={t('Continue with race date')}
                  testID="goal-wizard-continue-stub"
                  onPress={continueWithoutEvent}
                />
              ) : null}
              {onCreateEvent !== null ? (
                <Button
                  label={t('Create event')}
                  testID="goal-wizard-create-event"
                  onPress={openCreateEvent}
                />
              ) : null}
            </View>
          ) : null}

          {selectableEvents.length > 0 ? (
            <View className="gap-2">
              {selectableEvents.map((ev) => {
                const selected = form.eventIds.includes(ev.id);
                return (
                  <AnimatedPressable
                    key={ev.id}
                    testID={`goal-wizard-event-${ev.id}`}
                    onPress={() => onToggleEvent(ev.id)}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: selected }}
                    className={`rounded-xl border px-3 py-3 ${
                      selected ? 'border-brand bg-brand/15' : 'border-border bg-card'
                    }`}
                  >
                    <Text
                      className={`text-sm font-semibold ${
                        selected ? 'text-brand' : 'text-text-primary'
                      }`}
                    >
                      {ev.title}
                    </Text>
                    <Text className="mt-0.5 text-xs text-text-muted">
                      {[
                        ev.dateKey &&
                          localDateFromYmd(ev.dateKey).toLocaleDateString(dateLocale(), {
                            month: 'short',
                            day: 'numeric',
                            year: 'numeric',
                          }),
                        eventTypeLabel(ev),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </Text>
                  </AnimatedPressable>
                );
              })}
            </View>
          ) : null}

          {selectableEvents.length > 0 ? (
            <>
              <Button
                label={t('Continue')}
                testID="goal-wizard-continue-configure"
                disabled={form.eventIds.length === 0}
                onPress={continueFromEvents}
              />
              {allowEventDataStub ? (
                <Button
                  label={t('Enter another race')}
                  variant="secondary"
                  testID="goal-wizard-continue-stub"
                  onPress={continueWithoutEvent}
                />
              ) : (
                <Button
                  label={t('Create event')}
                  variant="secondary"
                  testID="goal-wizard-create-event"
                  onPress={openCreateEvent}
                />
              )}
            </>
          ) : null}
        </>
      ) : null}

      {step === 'configure' ? (
        <>
          <AnimatedPressable
            hitSlop={8}
            onPress={() => {
              hapticLight();
              setStep(form.type === 'EVENT' ? 'events' : 'type');
            }}
            accessibilityRole="button"
            className="self-start"
            testID="goal-wizard-back-configure"
          >
            <Text className="text-sm font-semibold text-brand">
              ← {form.type === 'EVENT' ? t('Events') : t('Goal type')}
            </Text>
          </AnimatedPressable>

          <Text accessibilityRole="header" className="text-base font-semibold text-text-primary">
            {t('Configure {label}', {
              label: GOAL_TYPE_OPTIONS.find((t) => t.id === form.type)?.label ?? t('Goal'),
            })}
          </Text>

          <View>
            <Text className="mb-2 text-sm font-medium text-text-muted">{t('Goal title')}</Text>
            <TextInput
              accessibilityLabel={t('Goal title')}
              testID="goal-wizard-title"
              className={`rounded-xl border bg-card px-4 py-3 text-base text-text-primary ${fieldBorder(errorAt('title'))}`}
              placeholder={t('e.g. Sub-4 Hour Marathon or Lose 5kg')}
              placeholderTextColor={theme.textMuted}
              value={form.title}
              onChangeText={(title) => patchForm({ title })}
            />
            <Text className="mt-1.5 text-xs text-text-muted">
              {t('Make the title descriptive so coaching context stays clear.')}
            </Text>
          </View>

          <DateYmdField
            minimumDate={localDateFromYmd(todayKey)}
            label={t('Goal deadline')}
            value={form.targetDate}
            onChange={(targetDate) => patchForm({ targetDate })}
            testID="goal-wizard-target-date"
            error={errorAt('targetDate')}
          />

          <View>
            <Text className="mb-2 text-sm font-medium text-text-muted">{t('Priority')}</Text>
            <View className="flex-row flex-wrap gap-2">
              {PRIORITY_OPTIONS.map((p) => (
                <Chip
                  key={p.id}
                  label={p.label}
                  selected={form.priority === p.id}
                  testID={`goal-wizard-priority-${p.id}`}
                  onPress={() => {
                    hapticLight();
                    patchForm({ priority: p.id });
                  }}
                />
              ))}
            </View>
          </View>

          {form.type === 'EVENT' ? (
            <View>
              <Text className="mb-2 text-sm font-medium text-text-muted">{t('Race type')}</Text>
              <View className="flex-row flex-wrap gap-2">
                {EVENT_SUBTYPES.map((sub) => (
                  <Chip
                    key={sub}
                    label={tTerm(sub)}
                    selected={form.eventType === sub}
                    testID={`goal-wizard-event-type-${sub.replace(/\W+/g, '-')}`}
                    onPress={() => {
                      hapticLight();
                      patchForm({ eventType: form.eventType === sub ? '' : sub });
                    }}
                  />
                ))}
              </View>
              {form.eventIds.length > 0 ? (
                <Text className="mt-2 text-xs text-text-muted">
                  {tn(form.eventIds.length, 'Linked: {count} event', 'Linked: {count} events')}
                </Text>
              ) : allowEventDataStub ? (
                <Text className="mt-2 text-xs text-text-muted">
                  {t('No calendar event linked yet — we’ll create one from this title and date.')}
                </Text>
              ) : null}
            </View>
          ) : null}

          {form.type === 'BODY_COMPOSITION' ? (
            <View className="flex-row gap-3">
              <View className="flex-1">
                <Text className="mb-2 text-sm font-medium text-text-muted">
                  {t('Start weight ({unit})', { unit: weightUnit })}
                </Text>
                <TextInput
                  accessibilityLabel={t('Start weight ({unit})', { unit: weightUnit })}
                  testID="goal-wizard-start-value"
                  className={`rounded-xl border bg-card px-4 py-3 text-base text-text-primary ${fieldBorder(errorAt('startValue'))}`}
                  keyboardType="decimal-pad"
                  value={form.startValue}
                  onChangeText={(startValue) => patchForm({ startValue })}
                  placeholder={weightUnits === 'Pounds' ? '165' : '75'}
                  placeholderTextColor={theme.textMuted}
                />
              </View>
              <View className="flex-1">
                <Text className="mb-2 text-sm font-medium text-text-muted">
                  {t('Target weight ({unit})', { unit: weightUnit })}
                </Text>
                <TextInput
                  accessibilityLabel={t('Target weight ({unit})', { unit: weightUnit })}
                  testID="goal-wizard-target-value"
                  className={`rounded-xl border bg-card px-4 py-3 text-base text-text-primary ${fieldBorder(errorAt('targetValue'))}`}
                  keyboardType="decimal-pad"
                  value={form.targetValue}
                  onChangeText={(targetValue) => patchForm({ targetValue })}
                  placeholder={weightUnits === 'Pounds' ? '155' : '70'}
                  placeholderTextColor={theme.textMuted}
                />
              </View>
            </View>
          ) : null}

          {form.type === 'PERFORMANCE' ? (
            <>
              <View>
                <Text className="mb-2 text-sm font-medium text-text-muted">{t('Metric')}</Text>
                <View className="flex-row flex-wrap gap-2">
                  {PERFORMANCE_METRICS.map((m) => (
                    <Chip
                      key={m}
                      label={goalMetricLabel({ type: form.type, metric: m }, units) ?? m}
                      selected={form.metric === m}
                      testID={`goal-wizard-metric-${m.replace(/\W+/g, '-')}`}
                      onPress={() => {
                        hapticLight();
                        patchForm({ metric: m });
                      }}
                    />
                  ))}
                </View>
              </View>
              <View className="flex-row gap-3">
                <View className="flex-1">
                  <Text className="mb-2 text-sm font-medium text-text-muted">{t('Start')}</Text>
                  <TextInput
                    accessibilityLabel={t('Start')}
                    testID="goal-wizard-start-value"
                    className={`rounded-xl border bg-card px-4 py-3 text-base text-text-primary ${fieldBorder(errorAt('startValue'))}`}
                    // The decimal pad of iOS has no colon.
                    keyboardType={paceInput ? 'numbers-and-punctuation' : 'decimal-pad'}
                    value={form.startValue}
                    onChangeText={(startValue) => patchForm({ startValue })}
                    placeholderTextColor={theme.textMuted}
                  />
                </View>
                <View className="flex-1">
                  <Text className="mb-2 text-sm font-medium text-text-muted">{t('Target')}</Text>
                  <TextInput
                    accessibilityLabel={t('Target')}
                    testID="goal-wizard-target-value"
                    className={`rounded-xl border bg-card px-4 py-3 text-base text-text-primary ${fieldBorder(errorAt('targetValue'))}`}
                    // The decimal pad of iOS has no colon.
                    keyboardType={paceInput ? 'numbers-and-punctuation' : 'decimal-pad'}
                    value={form.targetValue}
                    onChangeText={(targetValue) => patchForm({ targetValue })}
                    placeholderTextColor={theme.textMuted}
                  />
                </View>
              </View>
              {paceInput ? (
                <Text className="text-xs text-text-muted">
                  {thresholdPaceHelperText(goalPaceUnit(units))}
                </Text>
              ) : null}
            </>
          ) : null}

          {form.type === 'CONSISTENCY' ? (
            <>
              <View>
                <Text className="mb-2 text-sm font-medium text-text-muted">
                  {t('Weekly commitment')}
                </Text>
                <View className="flex-row flex-wrap gap-2">
                  {CONSISTENCY_METRICS.map((m) => (
                    <Chip
                      key={m}
                      label={tTerm(m)}
                      selected={form.metric === m}
                      testID={`goal-wizard-metric-${m}`}
                      onPress={() => {
                        hapticLight();
                        patchForm({ metric: m });
                      }}
                    />
                  ))}
                </View>
              </View>
              <View>
                <Text className="mb-2 text-sm font-medium text-text-muted">
                  {t('Target per week')}
                </Text>
                <TextInput
                  accessibilityLabel={t('Target per week')}
                  testID="goal-wizard-target-value"
                  className={`rounded-xl border bg-card px-4 py-3 text-base text-text-primary ${fieldBorder(errorAt('targetValue'))}`}
                  keyboardType="decimal-pad"
                  value={form.targetValue}
                  onChangeText={(targetValue) => patchForm({ targetValue })}
                  placeholder={t('e.g. {example}', { example: '8' })}
                  placeholderTextColor={theme.textMuted}
                />
                <Text className="mt-1.5 text-xs text-text-muted">
                  {t('This sets a habit target date for building and holding this level.')}
                </Text>
              </View>
            </>
          ) : null}

          <View>
            <Text className="mb-2 text-sm font-medium text-text-muted">
              {t('Notes & motivation (optional)')}
            </Text>
            <TextInput
              accessibilityLabel={t('Notes & motivation (optional)')}
              testID="goal-wizard-notes"
              className="min-h-[88px] rounded-xl border border-border-control bg-card px-4 py-3 text-base text-text-primary"
              multiline
              textAlignVertical="top"
              placeholder={t('Add why this goal matters…')}
              placeholderTextColor={theme.textMuted}
              value={form.description}
              onChangeText={(description) => patchForm({ description })}
            />
          </View>

          {error ? (
            <View className="rounded-xl border border-danger/40 bg-tint-error p-3">
              <Text accessibilityLiveRegion="polite" className="text-sm text-danger">
                {error.message}
              </Text>
            </View>
          ) : null}

          <Button
            label={t('Create goal')}
            testID="goal-wizard-submit"
            loading={createGoal.isPending}
            disabled={createGoal.isPending}
            onPress={() => void onSubmit()}
          />
        </>
      ) : null}
    </View>
  );
}
