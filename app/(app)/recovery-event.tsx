/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md · designed-as-app */
import { useReduceMotion } from '@/src/hooks/useReduceMotion';
import { announceIfRepeated, useAnnounce } from '@/src/hooks/useAnnounce';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  LayoutAnimation,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  UIManager,
  View,
} from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { friendlyError } from '@/src/api/errors';
import { Button } from '@/src/components/Button';
import { DateYmdField } from '@/src/components/DateYmdField';
import { Spinner } from '@/src/components/Spinner';
import { AppIcon, type IconName } from '@/src/components/AppIcon';
import {
  applyTimePreset,
  emptyRecoveryEventForm,
  eventTimeError,
  eventTypeBadgeLabel,
  formFromRecoveryItem,
  isDescriptionValid,
  splitLocalTimestamp,
  toJourneyPayload,
} from '@/src/features/recovery/mapRecovery';
import {
  DESCRIPTION_MAX,
  JOURNEY_EVENT_OPTIONS,
  SEVERITY_PRESETS,
  optionById,
} from '@/src/features/recovery/taxonomy';
import {
  RECOVERY_HISTORY_DAYS,
  useCreateJourneyEvent,
  useDeleteJourneyEvent,
  useRecoveryContextQuery,
  useUpdateJourneyEvent,
} from '@/src/features/recovery/useRecovery';
import type {
  JourneyEventOptionId,
  RecoveryEventFormValues,
  SeverityPresetId,
  TimePresetId,
} from '@/src/features/recovery/types';
import { useFormSave } from '@/src/hooks/useFormSave';
import { useKeyboardOverlap } from '@/src/hooks/useKeyboardOverlap';
import { useAthleteProfileQuery } from '@/src/features/profile/useProfile';
import { useLocalToday } from '@/src/hooks/useLocalToday';
import { localDateFromYmd } from '@/src/lib/date';
import { hapticError, hapticLight } from '@/src/lib/haptics';
import { useThemeColors } from '@/src/theme/useThemeColors';
import { t } from '@/src/i18n';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

const TIME_PRESETS: { id: TimePresetId; label: string }[] = [
  { id: 'now', label: t('Now') },
  { id: 'earlier-today', label: t('Earlier today') },
  { id: 'yesterday', label: t('Yesterday') },
  { id: 'custom', label: t('Custom') },
];

const LIST_LAYOUT = {
  duration: 240,
  create: {
    type: LayoutAnimation.Types.easeInEaseOut,
    property: LayoutAnimation.Properties.opacity,
  },
  update: { type: LayoutAnimation.Types.easeInEaseOut },
  delete: {
    type: LayoutAnimation.Types.easeInEaseOut,
    property: LayoutAnimation.Properties.opacity,
  },
};

function selectStyles(theme: ReturnType<typeof useThemeColors>) {
  return {
    active: {
      borderColor: theme.brand,
      backgroundColor: `${theme.brand}1a`,
    } as const,
    idle: {
      borderColor: theme.border,
      backgroundColor: `${theme.card}99`,
    } as const,
  };
}

function OptionGlyph({
  icon,
  active,
  size = 'md',
}: {
  icon: IconName;
  active?: boolean;
  size?: 'sm' | 'md';
}) {
  const theme = useThemeColors();
  const tint = active ? theme.brand : theme.textMuted;
  return (
    <View className="mr-3 h-5 w-5 items-center justify-center">
      <AppIcon name={icon} size={size === 'sm' ? 15 : 17} tintColor={tint} />
    </View>
  );
}

function animateList() {
  LayoutAnimation.configureNext(LIST_LAYOUT);
}

export default function RecoveryEventScreen() {
  const profile = useAthleteProfileQuery();
  if (profile.isLoading) return <Spinner />;
  return <RecoveryEventForm initialZone={profile.data?.timezone} />;
}

function RecoveryEventForm({ initialZone }: { initialZone?: string | null }) {
  // A profile refresh must not reinterpret a time the athlete has already entered.
  const [timeZone] = useState(initialZone);
  const theme = useThemeColors();
  const { active: activeSelectStyle, idle: idleSelectStyle } = selectStyles(theme);
  const reduceMotion = useReduceMotion();

  const params = useLocalSearchParams<{ id?: string }>();
  const sourceRecordId =
    typeof params.id === 'string' && params.id && params.id !== 'undefined' ? params.id : undefined;
  const isEdit = Boolean(sourceRecordId);

  const { save, message } = useFormSave();
  const recent = useRecoveryContextQuery();
  const isRecent = recent.data?.some((item) => item.sourceRecordId === sourceRecordId) ?? false;
  // The list of events also opens older ones.
  const history = useRecoveryContextQuery(RECOVERY_HISTORY_DAYS, { enabled: isEdit && !isRecent });
  const recoveryItems = isRecent ? recent.data : history.data;
  const isLoading = recent.isLoading || history.isLoading;
  const createMutation = useCreateJourneyEvent();
  const updateMutation = useUpdateJourneyEvent();
  const deleteMutation = useDeleteJourneyEvent();

  const existing = useMemo(
    () =>
      recoveryItems?.find(
        (item) => item.kind !== 'daily_checkin' && item.sourceRecordId === sourceRecordId,
      ) ?? null,
    [recoveryItems, sourceRecordId],
  );

  const { containerRef, overlap } = useKeyboardOverlap();
  // Seed from cache when present so edit does not flash empty defaults.
  const [values, setValues] = useState<RecoveryEventFormValues>(() =>
    existing
      ? formFromRecoveryItem(existing, timeZone)
      : emptyRecoveryEventForm(new Date(), timeZone),
  );
  const [error, setError] = useState<string | null>(null);
  useAnnounce(error);
  const [hydrated, setHydrated] = useState(() => !isEdit || Boolean(existing));
  /** Full option list with subtitles — create starts open; edit starts settled. */
  const [browsingOptions, setBrowsingOptions] = useState(!isEdit);
  /** After first pick (or edit hydrate), severity / when / notes unlock. */
  const [detailsUnlocked, setDetailsUnlocked] = useState(isEdit);
  const lastHydratedKeyRef = useRef<string | null>(
    isEdit && existing ? existing.id : isEdit ? null : 'create',
  );

  useEffect(() => {
    if (!isEdit) {
      if (lastHydratedKeyRef.current === 'create') return;
      lastHydratedKeyRef.current = 'create';
      setValues(emptyRecoveryEventForm(new Date(), timeZone));
      setBrowsingOptions(true);
      setDetailsUnlocked(false);
      setHydrated(true);
      return;
    }

    if (!existing) return;
    if (lastHydratedKeyRef.current === existing.id) return;
    lastHydratedKeyRef.current = existing.id;
    setValues(formFromRecoveryItem(existing, timeZone));
    setBrowsingOptions(false);
    setDetailsUnlocked(true);
    setHydrated(true);
  }, [isEdit, existing, timeZone]);

  const selectedOption = optionById(values.optionId);
  const pending = createMutation.isPending || updateMutation.isPending || deleteMutation.isPending;
  const today = useLocalToday(timeZone);
  const { date: eventDate, time: eventTime } = splitLocalTimestamp(values.localTimestamp);

  const patch = <K extends keyof RecoveryEventFormValues>(
    key: K,
    value: RecoveryEventFormValues[K],
  ) => {
    setError(null);
    setValues((prev) => ({ ...prev, [key]: value }));
  };

  const onSelectOption = (id: JourneyEventOptionId) => {
    hapticLight();
    if (!reduceMotion) animateList();
    setError(null);
    setValues((prev) => ({ ...prev, optionId: id }));
    setBrowsingOptions(false);
    setDetailsUnlocked(true);
  };

  const onExpandOptions = () => {
    hapticLight();
    if (!reduceMotion) animateList();
    setBrowsingOptions(true);
  };

  const setEventTime = (date: string, time: string) => {
    setError(null);
    setValues((prev) => ({ ...prev, timePreset: 'custom', localTimestamp: `${date}T${time}` }));
  };

  const onSelectTimePreset = (preset: TimePresetId) => {
    setError(null);
    setValues((prev) => ({
      ...prev,
      timePreset: preset,
      localTimestamp:
        preset === 'custom' ? prev.localTimestamp : applyTimePreset(preset, new Date(), timeZone),
    }));
  };

  const onSave = async () => {
    const problem = isDescriptionValid(values.description)
      ? eventTimeError(values, new Date(), timeZone)
      : t('Notes must be {max} characters or fewer.', { max: DESCRIPTION_MAX });
    if (problem) {
      hapticError();
      announceIfRepeated(problem, error);
      setError(problem);
      return;
    }
    setError(null);
    try {
      const payload = toJourneyPayload(values, timeZone);
      await save(
        async () => {
          if (isEdit && sourceRecordId) {
            await updateMutation.mutateAsync({
              id: sourceRecordId,
              payload,
              original: values.original?.payload,
              partial: existing?.supportsPartialEdit,
            });
          } else {
            await createMutation.mutateAsync(payload);
          }
        },
        () => router.back(),
      );
    } catch (err) {
      setError(friendlyError(err, t('Save failed')));
    }
  };

  const onDelete = () => {
    if (!sourceRecordId || !existing?.deletable) return;
    Alert.alert(
      t('Delete recovery event?'),
      t('This removes the event from your recovery history.'),
      [
        { text: t('Cancel'), style: 'cancel' },
        {
          text: t('Delete'),
          style: 'destructive',
          onPress: () => {
            void (async () => {
              try {
                await save(
                  () => deleteMutation.mutateAsync(sourceRecordId),
                  () => router.back(),
                );
              } catch (err) {
                setError(friendlyError(err, t('Delete failed')));
              }
            })();
          },
        },
      ],
    );
  };

  if (message)
    return (
      <Text accessibilityLiveRegion="polite" className="p-6 text-text-primary">
        {message}
      </Text>
    );
  if (isEdit && isLoading && !hydrated) {
    return (
      <View className="flex-1 items-center justify-center bg-surface">
        <Spinner />
      </View>
    );
  }

  if (isEdit && !isLoading && !existing) {
    return (
      <View className="content-column flex-1 items-center justify-center bg-surface px-6">
        <Text className="text-center text-base text-text-muted">
          {t('This recovery event is no longer available.')}
        </Text>
        <Pressable
          accessibilityRole="button"
          className="mt-4"
          hitSlop={8}
          onPress={() => router.back()}
        >
          <Text className="font-semibold text-brand">{t('Go back')}</Text>
        </Pressable>
      </View>
    );
  }

  if (isEdit && existing && !existing.editable) {
    return (
      <View className="content-column flex-1 bg-surface px-6 pt-4">
        <Text accessibilityRole="header" className="text-2xl font-semibold text-text-primary">
          {existing.label}
        </Text>
        <Text className="mt-2 text-sm text-text-muted">
          {t('Imported events are read-only. Open Coach Watts to review the source.')}
        </Text>
        <Text className="mt-4 text-base text-text-body">
          {existing.description || t('No additional context provided.')}
        </Text>
        <Button
          variant="secondary"
          className="mt-8"
          label={t('Close')}
          onPress={() => router.back()}
        />
      </View>
    );
  }

  return (
    <>
      <Stack.Screen
        options={{
          title: t('Recovery event'),
          headerShown: true,
        }}
      />
      <View ref={containerRef} className="flex-1 bg-surface">
        <ScrollView
          className="flex-1"
          contentContainerClassName="content-column px-6 pt-4"
          contentContainerStyle={{ paddingBottom: 48 + overlap }}
          keyboardShouldPersistTaps="handled"
        >
          <Text className="text-base text-text-muted">
            {t('Capture what helps explain unusual recovery, sleep, or training response.')}
          </Text>

          <View className="mt-6 flex-row items-center justify-between">
            <Text
              accessibilityRole="header"
              className="text-xs font-semibold uppercase tracking-widest text-text-muted"
            >
              {t('What happened?')}
            </Text>
            {!browsingOptions ? (
              <Pressable
                hitSlop={8}
                onPress={onExpandOptions}
                accessibilityRole="button"
                accessibilityLabel={t('Back to all options')}
              >
                <Text className="text-sm font-semibold text-brand">{t('Back')}</Text>
              </Pressable>
            ) : null}
          </View>

          <View className="mt-2 gap-2">
            {(browsingOptions
              ? JOURNEY_EVENT_OPTIONS
              : JOURNEY_EVENT_OPTIONS.filter((option) => option.id === values.optionId)
            ).map((option) => {
              const active = values.optionId === option.id;
              return (
                <Pressable
                  key={option.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  className="rounded-xl border px-4 py-3"
                  style={active ? activeSelectStyle : idleSelectStyle}
                  onPress={() => {
                    if (browsingOptions) {
                      onSelectOption(option.id);
                      return;
                    }
                    // Settled: tap selected card to go back to the full list
                    onExpandOptions();
                  }}
                >
                  <View className="flex-row items-start">
                    <OptionGlyph icon={option.icon} active={active} />
                    <View className="min-w-0 flex-1">
                      <Text className="text-sm font-semibold text-text-primary">
                        {option.title}
                      </Text>
                      <Text className="mt-1 text-xs text-text-muted">{option.subtitle}</Text>
                    </View>
                  </View>
                </Pressable>
              );
            })}
          </View>

          {!browsingOptions ? (
            <Text className="mt-3 text-xs text-text-muted">
              {t('Logged as {eventTypeBadgeLabel}', {
                eventTypeBadgeLabel: eventTypeBadgeLabel(selectedOption.eventType).toLowerCase(),
              })}
            </Text>
          ) : (
            <Text className="mt-3 text-xs text-text-muted">{t('Tap an option to continue.')}</Text>
          )}

          {detailsUnlocked ? (
            <Animated.View entering={FadeInDown.duration(280)}>
              <Text
                accessibilityRole="header"
                className="mb-2 mt-6 text-xs font-semibold uppercase tracking-widest text-text-muted"
              >
                {t('How much did it affect you?')}
              </Text>
              <View className="gap-2">
                {SEVERITY_PRESETS.map((level) => {
                  const active = values.severityPreset === level.id;
                  return (
                    <Pressable
                      accessibilityRole="radio"
                      accessibilityState={{ checked: active }}
                      key={level.id}
                      className="rounded-xl border px-4 py-3"
                      style={active ? activeSelectStyle : idleSelectStyle}
                      onPress={() => {
                        hapticLight();
                        patch('severityPreset', level.id as SeverityPresetId);
                      }}
                    >
                      <View className="flex-row items-start">
                        <OptionGlyph icon={level.icon} active={active} />
                        <View className="min-w-0 flex-1">
                          <View className="flex-row items-center justify-between">
                            <Text className="text-sm font-semibold text-text-primary">
                              {level.label}
                            </Text>
                            <Text className="text-xs text-text-muted">{level.value}/10</Text>
                          </View>
                          <Text className="mt-1 text-xs text-text-muted">{level.description}</Text>
                        </View>
                      </View>
                    </Pressable>
                  );
                })}
              </View>

              <Text
                accessibilityRole="header"
                className="mb-2 mt-6 text-xs font-semibold uppercase tracking-widest text-text-muted"
              >
                {t('When did this happen?')}
              </Text>
              <View className="flex-row flex-wrap gap-2">
                {TIME_PRESETS.map((preset) => {
                  const active = values.timePreset === preset.id;
                  return (
                    <Pressable
                      hitSlop={{ top: 6, bottom: 6 }}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: active }}
                      key={preset.id}
                      className="rounded-full border px-3 py-2"
                      style={
                        active
                          ? activeSelectStyle
                          : { borderColor: theme.borderStrong, backgroundColor: 'transparent' }
                      }
                      onPress={() => {
                        hapticLight();
                        onSelectTimePreset(preset.id);
                      }}
                    >
                      <Text
                        className={`text-xs font-semibold ${active ? 'text-brand' : 'text-text-primary'}`}
                      >
                        {preset.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              <View className="mt-3">
                <DateYmdField
                  testID="recovery-event-date"
                  label={t('Date')}
                  value={eventDate}
                  maximumDate={localDateFromYmd(today)}
                  onChange={(date) => setEventTime(date, eventTime)}
                />
              </View>
              <Text className="mt-1 text-sm font-medium text-text-muted">{t('Time')}</Text>
              <TextInput
                testID="recovery-event-time"
                accessibilityLabel={t('Time')}
                className="mt-2 rounded-xl border border-border-control bg-card px-4 py-3 text-base text-text-primary"
                placeholderTextColor={theme.textMuted}
                placeholder="19:30"
                value={eventTime}
                onChangeText={(time) => setEventTime(eventDate, time)}
                autoCapitalize="none"
                autoCorrect={false}
              />

              <Text
                accessibilityRole="header"
                className="mb-2 mt-6 text-xs font-semibold uppercase tracking-widest text-text-muted"
              >
                {t('Tell Coach Watts more')}
              </Text>
              <TextInput
                accessibilityLabel={t('Tell Coach Watts more')}
                className="rounded-xl border border-border-control bg-card px-4 py-3 text-base text-text-primary"
                placeholderTextColor={theme.textMuted}
                placeholder={t('Symptoms, trigger, what changed…')}
                value={values.description}
                onChangeText={(text) => patch('description', text)}
                multiline
                style={{ minHeight: 100, textAlignVertical: 'top' }}
              />
              <Text className="mt-1 text-xs text-text-muted">
                {values.description.length}/{DESCRIPTION_MAX}
              </Text>

              {error ? (
                <Text accessibilityLiveRegion="polite" className="mt-4 text-sm text-danger">
                  {error}
                </Text>
              ) : null}

              <Button
                className="mt-6"
                label={isEdit ? t('Save changes') : t('Log event')}
                onPress={() => void onSave()}
                loading={createMutation.isPending || updateMutation.isPending}
                disabled={pending}
              />

              {isEdit && existing?.deletable ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ busy: deleteMutation.isPending }}
                  accessibilityLabel={t('Delete')}
                  className="mt-3 items-center rounded-xl border border-danger/40 py-3.5"
                  onPress={onDelete}
                  disabled={pending}
                >
                  {deleteMutation.isPending ? (
                    <Spinner tone="danger" />
                  ) : (
                    <Text className="text-base font-semibold text-danger">{t('Delete')}</Text>
                  )}
                </Pressable>
              ) : null}
            </Animated.View>
          ) : null}

          <Pressable
            accessibilityRole="button"
            className="mt-3 items-center rounded-xl border border-border-strong py-3.5"
            onPress={() => router.back()}
          >
            <Text className="text-base font-semibold text-text-primary">{t('Cancel')}</Text>
          </Pressable>
        </ScrollView>
      </View>
    </>
  );
}
