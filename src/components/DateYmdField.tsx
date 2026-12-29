/* Hallmark · component: date-ymd-field · genre: modern-minimal · design-system: docs/DESIGN.md
 * states: default · press · focus (sheet) · disabled · selected chips · confirm
 */
import { DateTimePicker } from '@expo/ui/community/datetime-picker';
import { useMemo, useState } from 'react';
import { Platform, Text, useColorScheme, View } from 'react-native';

import { AnimatedPressable } from '@/src/components/AnimatedPressable';
import { BottomSheet } from '@/src/components/BottomSheet';
import { Button } from '@/src/components/Button';
import { localDateFromYmd, localDateYmd } from '@/src/lib/date';
import { addLocalMonthsYmd, isValidCalendarYmd } from '@/src/features/log/mapLogForm';
import { hapticLight } from '@/src/lib/haptics';
import { useThemeColors } from '@/src/theme/useThemeColors';
import { dateLocale, t } from '@/src/i18n';

const PRESETS = [
  { months: 1, label: t('+1 mo') },
  { months: 3, label: t('+3 mo') },
  { months: 6, label: t('+6 mo') },
] as const;

type Props = {
  value: string;
  onChange: (ymd: string) => void;
  label?: string;
  /** Earliest selectable day (local). Defaults to today, or to no limit with a latest day. */
  minimumDate?: Date;
  /** Latest selectable day (local). Also hides the shortcuts to days ahead. */
  maximumDate?: Date;
  testID?: string;
  disabled?: boolean;
  /** What is wrong with the date. Marks the field; the form shows the text. */
  error?: string | null;
};

function ymdToLocalDate(ymd: string): Date | null {
  if (!isValidCalendarYmd(ymd)) return null;
  return localDateFromYmd(ymd);
}

function formatYmdLabel(ymd: string): string {
  const date = ymdToLocalDate(ymd);
  if (!date) return t('Pick a date');
  return date.toLocaleDateString(dateLocale(), {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function DateYmdField({
  value,
  onChange,
  label = t('Target date'),
  minimumDate,
  maximumDate,
  testID,
  disabled = false,
  error,
}: Props) {
  const theme = useThemeColors();
  const scheme = useColorScheme();
  const [open, setOpen] = useState(false);
  const [draftYmd, setDraftYmd] = useState(value);

  const minDate = useMemo(
    () => minimumDate ?? (maximumDate ? undefined : ymdToLocalDate(localDateYmd())!),
    [minimumDate, maximumDate],
  );
  const pickerValue = useMemo(() => {
    const fromDraft = ymdToLocalDate(draftYmd);
    if (fromDraft) return fromDraft;
    const fromValue = ymdToLocalDate(value);
    return fromValue ?? minDate ?? maximumDate ?? new Date();
  }, [draftYmd, value, minDate, maximumDate]);

  const applyYmd = (ymd: string) => {
    onChange(ymd);
    hapticLight();
  };

  const openPicker = () => {
    if (disabled) return;
    hapticLight();
    setDraftYmd(isValidCalendarYmd(value) ? value : localDateYmd(minDate ?? maximumDate));
    setOpen(true);
  };

  const closePicker = () => setOpen(false);

  const confirmDraft = () => {
    const next = isValidCalendarYmd(draftYmd) ? draftYmd : localDateYmd(pickerValue);
    applyYmd(next);
    setOpen(false);
  };

  return (
    <View>
      <Text className="text-sm font-medium text-text-muted">{label}</Text>
      <AnimatedPressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={`${label}, ${formatYmdLabel(value)}`}
        accessibilityState={{ disabled }}
        hitSlop={8}
        disabled={disabled}
        onPress={openPicker}
        className={`mt-2 rounded-xl border bg-card px-4 py-3 ${
          error ? 'border-danger' : 'border-border-strong'
        } ${disabled ? 'opacity-50' : ''}`}
      >
        <Text className="text-base font-medium text-text-primary">{formatYmdLabel(value)}</Text>
        {isValidCalendarYmd(value) ? null : (
          <Text className="mt-0.5 text-xs text-text-muted">{t('Tap to choose')}</Text>
        )}
      </AnimatedPressable>

      <View className="mt-2 flex-row flex-wrap gap-2">
        {(maximumDate ? [] : PRESETS).map((preset) => {
          const ymd = addLocalMonthsYmd(preset.months, minimumDate);
          const selected = value === ymd;
          return (
            <AnimatedPressable
              key={preset.months}
              testID={testID ? `${testID}-preset-${preset.months}` : undefined}
              accessibilityRole="button"
              accessibilityState={{ selected, disabled }}
              hitSlop={8}
              disabled={disabled}
              onPress={() => applyYmd(ymd)}
              className={`rounded-xl border px-3 py-2 ${
                selected ? 'border-brand bg-brand/15' : 'border-border bg-card'
              } ${disabled ? 'opacity-50' : ''}`}
            >
              <Text
                className={`text-sm font-semibold ${selected ? 'text-brand' : 'text-text-primary'}`}
              >
                {preset.label}
              </Text>
            </AnimatedPressable>
          );
        })}
      </View>

      {Platform.OS === 'android' && open ? (
        <DateTimePicker
          value={pickerValue}
          mode="date"
          presentation="dialog"
          minimumDate={minDate}
          maximumDate={maximumDate}
          accentColor={theme.brandOnSurface}
          onValueChange={(_event, selected) => {
            setOpen(false);
            if (selected) applyYmd(localDateYmd(selected));
          }}
          onDismiss={closePicker}
        />
      ) : null}

      {Platform.OS === 'ios' ? (
        <BottomSheet
          visible={open}
          onClose={closePicker}
          testID={testID ? `${testID}-sheet` : undefined}
          footer={
            <Button
              className="mt-4"
              label={t('Done')}
              onPress={confirmDraft}
              testID={testID ? `${testID}-done` : undefined}
            />
          }
        >
          <Text
            accessibilityRole="header"
            className="mb-3 text-base font-semibold text-text-primary"
          >
            {label}
          </Text>
          <DateTimePicker
            value={pickerValue}
            mode="date"
            display="inline"
            minimumDate={minDate}
            maximumDate={maximumDate}
            accentColor={theme.brandOnSurface}
            themeVariant={scheme === 'light' ? 'light' : 'dark'}
            onValueChange={(_event, selected) => {
              if (selected) setDraftYmd(localDateYmd(selected));
            }}
          />
        </BottomSheet>
      ) : null}
    </View>
  );
}
