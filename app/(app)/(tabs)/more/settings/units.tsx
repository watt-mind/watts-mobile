/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md · designed-as-app */
import { useAnnounce } from '@/src/hooks/useAnnounce';
import { Stack } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-screens/experimental';

import { friendlyError } from '@/src/api/errors';
import { Button } from '@/src/components/Button';
import { DetailSkeleton } from '@/src/components/Skeleton';
import {
  distanceUnitLabel,
  temperatureUnitLabel,
  weightUnitLabel,
} from '@/src/features/profile/mapProfile';
import { deviceTimeZone, filterTimeZones, listTimeZones } from '@/src/features/profile/timezones';
import { useAthleteProfileQuery, usePatchUnitsLocale } from '@/src/features/profile/useProfile';
import type {
  AthleteProfile,
  DistanceUnits,
  TemperatureUnits,
  WeightUnits,
} from '@/src/features/profile/types';
import { hapticError, hapticLight, hapticSuccess } from '@/src/lib/haptics';
import { keepEdits } from '@/src/lib/keepEdits';
import { useThemeColors } from '@/src/theme/useThemeColors';
import { useTabScrollPadding } from '@/src/hooks/useTabScrollPadding';
import { t } from '@/src/i18n';

function ChoiceRow<T extends string>({
  title,
  options,
  value,
  onChange,
  disabled,
}: {
  title: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  return (
    <View className="border-b border-border/80 px-4 py-4">
      <Text accessibilityRole="header" className="text-base font-semibold text-text-primary">
        {title}
      </Text>
      <View className="mt-3 flex-row flex-wrap gap-2">
        {options.map((option) => {
          const selected = option.value === value;
          return (
            <Pressable
              hitSlop={{ top: 6, bottom: 6 }}
              key={option.value}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              disabled={disabled}
              className={`rounded-lg px-3 py-2 ${
                selected ? 'bg-brand-action' : 'border border-border-strong bg-card'
              } ${disabled ? 'opacity-50' : 'active:opacity-80'}`}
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

type UnitChoices = {
  distanceUnits: DistanceUnits;
  weightUnits: WeightUnits;
  temperatureUnits: TemperatureUnits;
  timezone: string;
};

function choicesFromProfile(profile: AthleteProfile): UnitChoices {
  return {
    distanceUnits: profile.distanceUnits,
    weightUnits: profile.weightUnits,
    temperatureUnits: profile.temperatureUnits,
    timezone: profile.timezone?.trim() || deviceTimeZone(),
  };
}

export default function UnitsLocaleScreen() {
  const theme = useThemeColors();
  const tabBottomPad = useTabScrollPadding();

  const { data, isLoading, isPaused, isError, error, failureReason, refetch } =
    useAthleteProfileQuery();
  const saveMutation = usePatchUnitsLocale();

  const [distanceUnits, setDistanceUnits] = useState<DistanceUnits>('Kilometers');
  const [weightUnits, setWeightUnits] = useState<WeightUnits>('Kilograms');
  const [temperatureUnits, setTemperatureUnits] = useState<TemperatureUnits>('Celsius');
  const [timezone, setTimezone] = useState(deviceTimeZone());
  const [timezoneQuery, setTimezoneQuery] = useState('');
  const [timezonePickerOpen, setTimezonePickerOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  useAnnounce(formError);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  useAnnounce(successMessage);
  const [previousChoices, setPreviousChoices] = useState<UnitChoices | undefined>();

  const allZones = useMemo(() => listTimeZones(), []);
  const filteredZones = useMemo(
    () => filterTimeZones(timezoneQuery, allZones).slice(0, 40),
    [allZones, timezoneQuery],
  );

  // Guarded render-time sync from query data (React derived-state pattern).
  // Compared by value: a refetch that changes other fields must not discard unsaved choices.
  const loadedChoices = data ? choicesFromProfile(data) : undefined;
  if (loadedChoices && JSON.stringify(loadedChoices) !== JSON.stringify(previousChoices)) {
    const form = { distanceUnits, weightUnits, temperatureUnits, timezone };
    const next = keepEdits(form, previousChoices, loadedChoices);
    setPreviousChoices(loadedChoices);
    setDistanceUnits(next.distanceUnits);
    setWeightUnits(next.weightUnits);
    setTemperatureUnits(next.temperatureUnits);
    setTimezone(next.timezone);
  }

  const onSave = async () => {
    setFormError(null);
    setSuccessMessage(null);
    try {
      await saveMutation.mutateAsync({
        distanceUnits,
        weightUnits,
        temperatureUnits,
        timezone,
      });
      hapticSuccess();
      setSuccessMessage(t('Units saved.'));
    } catch (err) {
      hapticError();
      setFormError(friendlyError(err, t('Failed to save units')));
    }
  };

  const pending = saveMutation.isPending;

  return (
    <>
      <Stack.Screen options={{ title: t('Units & locale'), headerShown: true }} />
      <SafeAreaView style={{ flex: 1, backgroundColor: theme.surface }}>
        {isLoading && !data ? (
          <DetailSkeleton />
        ) : (isError || isPaused) && !data ? (
          <View className="content-column flex-1 bg-surface px-6 pt-6">
            <Text className="text-danger">
              {friendlyError(error ?? failureReason, t('Failed to load units'))}
            </Text>
            <Button className="mt-4" label={t('Try again')} onPress={() => void refetch()} />
          </View>
        ) : (
          <ScrollView
            className="flex-1 bg-surface"
            contentContainerClassName="content-column px-6 pt-4"
            contentContainerStyle={{ paddingBottom: tabBottomPad }}
            keyboardShouldPersistTaps="handled"
          >
            <Text className="text-sm text-text-muted">
              {t('How distances, weight and temperature appear in the app.')}
            </Text>

            <View className="mt-6 overflow-hidden rounded-xl border border-border bg-card">
              <ChoiceRow
                title={t('Distance')}
                value={distanceUnits}
                disabled={pending}
                onChange={setDistanceUnits}
                options={[
                  {
                    value: 'Kilometers',
                    label: t('Kilometers ({unit})', { unit: distanceUnitLabel('Kilometers') }),
                  },
                  {
                    value: 'Miles',
                    label: t('Miles ({unit})', { unit: distanceUnitLabel('Miles') }),
                  },
                ]}
              />
              <ChoiceRow
                title={t('Weight')}
                value={weightUnits}
                disabled={pending}
                onChange={setWeightUnits}
                options={[
                  {
                    value: 'Kilograms',
                    label: t('Kilograms ({unit})', { unit: weightUnitLabel('Kilograms') }),
                  },
                  {
                    value: 'Pounds',
                    label: t('Pounds ({unit})', { unit: weightUnitLabel('Pounds') }),
                  },
                ]}
              />
              <ChoiceRow
                title={t('Temperature')}
                value={temperatureUnits}
                disabled={pending}
                onChange={setTemperatureUnits}
                options={[
                  {
                    value: 'Celsius',
                    label: t('Celsius ({unit})', { unit: temperatureUnitLabel('Celsius') }),
                  },
                  {
                    value: 'Fahrenheit',
                    label: t('Fahrenheit ({unit})', { unit: temperatureUnitLabel('Fahrenheit') }),
                  },
                ]}
              />

              <View className="px-4 py-4">
                <Text
                  accessibilityRole="header"
                  className="text-base font-semibold text-text-primary"
                >
                  {t('Timezone')}
                </Text>
                <Text className="mt-1 text-sm text-text-muted">
                  {timezone === deviceTimeZone()
                    ? t('Selected: {timezone} (device)', { timezone: timezone.replace(/_/g, ' ') })
                    : t('Selected: {timezone}', { timezone: timezone.replace(/_/g, ' ') })}
                </Text>
                <Text className="mt-1 text-sm text-text-muted">
                  {t(
                    'Your plan and planned meal times follow this timezone. The current day and other times in the app follow your phone.',
                  )}
                </Text>
                <Pressable
                  hitSlop={12}
                  accessibilityRole="button"
                  className="mt-2 self-start active:opacity-80"
                  disabled={pending}
                  onPress={() => {
                    hapticLight();
                    setTimezone(deviceTimeZone());
                    setTimezoneQuery('');
                    setTimezonePickerOpen(false);
                  }}
                >
                  <Text className="text-sm font-medium text-brand">{t('Use device timezone')}</Text>
                </Pressable>
                {!timezonePickerOpen ? (
                  <Pressable
                    hitSlop={12}
                    accessibilityRole="button"
                    className="mt-3 self-start active:opacity-80"
                    disabled={pending}
                    onPress={() => {
                      hapticLight();
                      setTimezonePickerOpen(true);
                    }}
                  >
                    <Text className="text-sm font-medium text-brand">{t('Change…')}</Text>
                  </Pressable>
                ) : (
                  <>
                    <TextInput
                      accessibilityLabel={t('Search timezones')}
                      className="mt-3 rounded-xl border border-border-control bg-surface px-4 py-3 text-base text-text-primary"
                      value={timezoneQuery}
                      onChangeText={setTimezoneQuery}
                      placeholder={t('Search timezones')}
                      placeholderTextColor={theme.textMuted}
                      editable={!pending}
                      autoCapitalize="none"
                      autoCorrect={false}
                      autoFocus
                    />
                    <View className="mt-3 max-h-56 overflow-hidden rounded-lg border border-border">
                      <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled">
                        {filteredZones.map((zone) => {
                          const selected = zone === timezone;
                          return (
                            <Pressable
                              accessibilityRole="radio"
                              accessibilityState={{ checked: zone === timezone, disabled: pending }}
                              key={zone}
                              className={`border-b border-border/80 px-3 py-2.5 ${
                                selected ? 'bg-border-strong' : ''
                              } active:opacity-80`}
                              disabled={pending}
                              onPress={() => {
                                hapticLight();
                                setTimezone(zone);
                                setTimezonePickerOpen(false);
                                setTimezoneQuery('');
                              }}
                            >
                              <Text
                                className={`text-sm ${selected ? 'text-brand' : 'text-text-primary'}`}
                              >
                                {zone.replace(/_/g, ' ')}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </ScrollView>
                    </View>
                  </>
                )}
              </View>
            </View>

            {formError ? (
              <Text accessibilityLiveRegion="polite" className="mt-4 text-sm text-danger">
                {formError}
              </Text>
            ) : null}
            {successMessage ? (
              <Text accessibilityLiveRegion="polite" className="mt-4 text-sm text-success">
                {successMessage}
              </Text>
            ) : null}

            <Button
              className="mt-6"
              label={t('Save units')}
              loading={pending}
              onPress={() => void onSave()}
            />
          </ScrollView>
        )}
      </SafeAreaView>
    </>
  );
}
