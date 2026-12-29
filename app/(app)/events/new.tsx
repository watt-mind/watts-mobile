/* Hallmark · genre: modern-minimal · macrostructure: Workbench · design-system: docs/DESIGN.md · designed-as-app
 * Events lite create — title + date + lite optionals.
 */
import { type Href, router, Stack } from 'expo-router';
import { useMemo, useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';

import { isReachabilityError, refusalMessage } from '@/src/api/errors';
import { AnimatedPressable } from '@/src/components/AnimatedPressable';
import { Button } from '@/src/components/Button';
import { DateYmdField } from '@/src/components/DateYmdField';
import { announceRepeatedErrors, fieldBorder, FieldError } from '@/src/components/FieldError';
import {
  buildCreateEventInput,
  defaultEventDateYmd,
  EVENT_PRIORITY_OPTIONS,
  EVENT_TYPE_OPTIONS,
  eventFormErrors,
  type EventFormErrors,
} from '@/src/features/events/buildCreateEvent';
import { formatClockTime } from '@/src/features/events/mapEvents';
import type { EventPriority } from '@/src/features/events/types';
import { useCreateEventMutation } from '@/src/features/events/useEvents';
import { useAthleteToday } from '@/src/features/profile/useAthleteToday';
import { useAnnounce } from '@/src/hooks/useAnnounce';
import { useFormSave } from '@/src/hooks/useFormSave';
import { useKeyboardOverlap } from '@/src/hooks/useKeyboardOverlap';
import { useScrollToFocusedField } from '@/src/hooks/useScrollToFocusedField';
import { t } from '@/src/i18n';
import { localDateFromYmd } from '@/src/lib/date';
import { hapticError, hapticLight, hapticSuccess } from '@/src/lib/haptics';
import { APP_HREFS } from '@/src/linking/appHrefs';
import { useThemeColors } from '@/src/theme/useThemeColors';

export default function NewEventScreen() {
  const theme = useThemeColors();
  const { save, message } = useFormSave();
  const createEvent = useCreateEventMutation();
  const { containerRef, overlap } = useKeyboardOverlap();
  const { scrollRef, contentRef, scrollToFocused } = useScrollToFocusedField(overlap);
  const [title, setTitle] = useState('');
  const today = useAthleteToday();
  const [pickedDate, setDate] = useState<string | null>(null);
  const date = pickedDate ?? defaultEventDateYmd(2, localDateFromYmd(today));
  const [type, setType] = useState('Ride');
  const [priority, setPriority] = useState<EventPriority | ''>('');
  const [location, setLocation] = useState('');
  const [description, setDescription] = useState('');
  const [startTime, setStartTime] = useState('');
  const [error, setError] = useState<{ message: string; canRetry: boolean } | null>(null);
  useAnnounce(error?.message);
  const [fieldErrors, setFieldErrors] = useState<EventFormErrors>({});
  const clearFieldError = (field: keyof EventFormErrors) =>
    setFieldErrors((prev) => ({ ...prev, [field]: undefined }));

  const values = useMemo(
    () => ({ title, date, type, priority, location, description, startTime }),
    [title, date, type, priority, location, description, startTime],
  );

  const onSubmit = async () => {
    setError(null);
    const found = eventFormErrors(values);
    announceRepeatedErrors(found, fieldErrors);
    setFieldErrors(found);
    if (Object.keys(found).length > 0) {
      hapticError();
      // The title and the date are at the top, out of sight of the button.
      if (found.title || found.date) scrollRef.current?.scrollTo({ y: 0, animated: true });
      return;
    }
    try {
      await save(
        () => createEvent.mutateAsync(buildCreateEventInput(values)),
        (created) => {
          hapticSuccess();
          router.replace(APP_HREFS.eventDetail(created.id) as Href);
        },
      );
    } catch (err) {
      hapticError();
      setError({
        message: refusalMessage(err, t('Could not create event')),
        // The same entries would be refused again.
        canRetry: isReachabilityError(err),
      });
    }
  };

  return (
    <>
      <Stack.Screen options={{ title: t('New event'), headerShown: true }} />
      <View ref={containerRef} testID="event-create-screen" className="flex-1 bg-surface">
        {message ? (
          <Text accessibilityLiveRegion="polite" className="p-6 text-text-primary">
            {message}
          </Text>
        ) : (
          <ScrollView
            ref={scrollRef}
            className="flex-1"
            contentContainerClassName="content-column px-6 pt-4"
            contentContainerStyle={{ paddingBottom: 40 + overlap }}
            keyboardShouldPersistTaps="handled"
          >
            <View ref={contentRef} collapsable={false}>
              <Text className="text-sm text-text-muted">
                {t('Add a race or life event. Edit and delete stay on Coach Watts web.')}
              </Text>

              <Text className="mt-6 text-sm font-medium text-text-muted">{t('Title')}</Text>
              <TextInput
                accessibilityLabel={t('Title')}
                testID="event-create-title"
                className={`mt-2 rounded-xl border bg-card px-4 py-3 text-base text-text-primary ${fieldBorder(fieldErrors.title)}`}
                placeholder={t('e.g. Autumn gran fondo')}
                placeholderTextColor={theme.textMuted}
                value={title}
                onChangeText={(text) => {
                  clearFieldError('title');
                  setTitle(text);
                }}
              />
              <FieldError message={fieldErrors.title} />

              <View className="mt-4">
                <DateYmdField
                  minimumDate={localDateFromYmd(today)}
                  label={t('Date')}
                  value={date}
                  onChange={(ymd) => {
                    clearFieldError('date');
                    setDate(ymd);
                  }}
                  testID="event-create-date"
                  error={fieldErrors.date}
                />
                <FieldError message={fieldErrors.date} />
              </View>

              <Text className="mt-4 text-sm font-medium text-text-muted">{t('Type')}</Text>
              <View className="mt-2 flex-row flex-wrap gap-2">
                {EVENT_TYPE_OPTIONS.map((item) => {
                  const selected = type === item.id;
                  return (
                    <AnimatedPressable
                      key={item.id}
                      testID={`event-create-type-${item.id}`}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: selected }}
                      hitSlop={8}
                      onPress={() => {
                        hapticLight();
                        setType(item.id);
                      }}
                      className={`rounded-xl border px-3 py-2 ${
                        selected ? 'border-brand bg-brand/15' : 'border-border bg-card'
                      }`}
                    >
                      <Text
                        className={`text-sm font-semibold ${
                          selected ? 'text-brand' : 'text-text-primary'
                        }`}
                      >
                        {item.label}
                      </Text>
                    </AnimatedPressable>
                  );
                })}
              </View>

              <Text className="mt-4 text-sm font-medium text-text-muted">{t('Priority')}</Text>
              <View className="mt-2 flex-row flex-wrap gap-2">
                {EVENT_PRIORITY_OPTIONS.map((item) => {
                  const selected = priority === item.id;
                  return (
                    <AnimatedPressable
                      key={item.id || 'none'}
                      testID={`event-create-priority-${item.id || 'none'}`}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: selected }}
                      hitSlop={8}
                      onPress={() => {
                        hapticLight();
                        setPriority(item.id);
                      }}
                      className={`rounded-xl border px-3 py-2 ${
                        selected ? 'border-brand bg-brand/15' : 'border-border bg-card'
                      }`}
                    >
                      <Text
                        className={`text-sm font-semibold ${
                          selected ? 'text-brand' : 'text-text-primary'
                        }`}
                      >
                        {item.label}
                      </Text>
                    </AnimatedPressable>
                  );
                })}
              </View>

              <Text className="mt-4 text-sm font-medium text-text-muted">
                {t('Location (optional)')}
              </Text>
              <TextInput
                accessibilityLabel={t('Location (optional)')}
                testID="event-create-location"
                className="mt-2 rounded-xl border border-border-control bg-card px-4 py-3 text-base text-text-primary"
                placeholder={t('City or venue')}
                placeholderTextColor={theme.textMuted}
                value={location}
                onChangeText={setLocation}
              />

              <Text className="mt-4 text-sm font-medium text-text-muted">
                {t('Start time (optional)')}
              </Text>
              <TextInput
                accessibilityLabel={t('Start time (optional)')}
                testID="event-create-start-time"
                className={`mt-2 rounded-xl border bg-card px-4 py-3 text-base text-text-primary ${fieldBorder(fieldErrors.startTime)}`}
                placeholder={formatClockTime('09:00')}
                placeholderTextColor={theme.textMuted}
                value={startTime}
                onChangeText={(text) => {
                  clearFieldError('startTime');
                  setStartTime(text);
                }}
                autoCapitalize="none"
              />
              <FieldError message={fieldErrors.startTime} />

              <Text className="mt-4 text-sm font-medium text-text-muted">
                {t('Notes (optional)')}
              </Text>
              <TextInput
                accessibilityLabel={t('Notes (optional)')}
                testID="event-create-notes"
                className="mt-2 min-h-[88px] rounded-xl border border-border-control bg-card px-4 py-3 text-base text-text-primary"
                placeholder={t('Course notes, travel, etc.')}
                placeholderTextColor={theme.textMuted}
                value={description}
                onChangeText={setDescription}
                onFocus={scrollToFocused}
                multiline
                textAlignVertical="top"
              />

              {error ? (
                <View className="mt-4 rounded-xl border border-danger/40 bg-tint-error p-3">
                  <Text accessibilityLiveRegion="polite" className="text-sm text-danger">
                    {error.message}
                  </Text>
                  {error.canRetry ? (
                    <AnimatedPressable
                      hitSlop={8}
                      onPress={() => {
                        hapticLight();
                        void onSubmit();
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={t('Retry')}
                      className="mt-2 self-start"
                      testID="event-create-retry"
                    >
                      <Text className="text-sm font-semibold text-brand">{t('Retry')}</Text>
                    </AnimatedPressable>
                  ) : null}
                </View>
              ) : null}

              <Button
                className="mt-8"
                label={t('Create event')}
                testID="event-create-submit"
                disabled={createEvent.isPending}
                loading={createEvent.isPending}
                onPress={() => void onSubmit()}
              />
            </View>
          </ScrollView>
        )}
      </View>
    </>
  );
}
