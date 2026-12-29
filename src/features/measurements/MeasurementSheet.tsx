/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md · designed-as-app */
import { announceIfRepeated, useAnnounce } from '@/src/hooks/useAnnounce';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, Text, TextInput, View } from 'react-native';

import { friendlyError } from '@/src/api/errors';
import { SheetKeyboardView } from '@/src/components/SheetKeyboardView';
import { Button } from '@/src/components/Button';
import {
  CUSTOM_UNIT_OPTIONS,
  DEFAULT_METRIC_KEY,
  findMetricOption,
  metricsInCategory,
  type MeasurementCategoryId,
} from '@/src/features/measurements/catalog';
import {
  displayUnitLabel,
  emptyMeasurementForm,
  measurementFormHasContent,
  measurementRangeError,
  prefersImperialMass,
  selectMetric,
  toCreatePayload,
} from '@/src/features/measurements/mapMeasurements';
import type { CanonicalUnit, MeasurementFormValues } from '@/src/features/measurements/types';
import { useDraftUnits } from '@/src/features/measurements/useDraftUnits';
import {
  useBodyMeasurementsQuery,
  useCreateBodyMeasurement,
} from '@/src/features/measurements/useMeasurements';
import { weightUnitLabel } from '@/src/features/profile/mapProfile';
import { useAthleteProfileQuery } from '@/src/features/profile/useProfile';

import { hapticError, hapticLight, hapticSuccess } from '@/src/lib/haptics';
import { useThemeColors } from '@/src/theme/useThemeColors';
import { t } from '@/src/i18n';
import { SheetBody } from '@/src/components/SheetBody';

const METRIC_CATEGORIES: { id: MeasurementCategoryId; label: string }[] = [
  { id: 'all', label: t('All Metrics') },
  { id: 'body', label: t('Body Comp') },
  { id: 'dimensions', label: t('Dimensions') },
];

interface MeasurementSheetProps {
  visible: boolean;
  onClose: () => void;
}

export function MeasurementSheet({ visible, onClose }: MeasurementSheetProps) {
  const theme = useThemeColors();
  const { data: profile } = useAthleteProfileQuery();
  const { data, isLoading: loadingMetrics } = useBodyMeasurementsQuery({ enabled: visible });
  const [openings, setOpenings] = useState(0);
  const createMutation = useCreateBodyMeasurement(openings);

  const weightUnits = profile?.weightUnits ?? 'Kilograms';
  const distanceUnits = profile?.distanceUnits ?? 'Kilometers';
  const unitOpts = useMemo(() => ({ weightUnits, distanceUnits }), [weightUnits, distanceUnits]);

  const [activeCategory, setActiveCategory] = useState<MeasurementCategoryId>('all');
  const [form, setForm] = useState<MeasurementFormValues>(emptyMeasurementForm(DEFAULT_METRIC_KEY));
  const latestForm = useRef(form);
  useEffect(() => {
    latestForm.current = form;
  }, [form]);
  const [error, setError] = useState<string | null>(null);
  useAnnounce(error);

  const [prevVisible, setPrevVisible] = useState(visible);
  if (visible !== prevVisible) {
    setPrevVisible(visible);
    if (visible) {
      setOpenings((count) => count + 1);
      setActiveCategory('all');
      setForm(emptyMeasurementForm(DEFAULT_METRIC_KEY));
      setError(null);
    }
  }

  /** Tells a save that ends late whether its form is still the open one. */
  const formId = useRef(0);
  useEffect(() => {
    formId.current += 1;
  }, [visible]);

  const draftUnits = useDraftUnits(form.value, unitOpts);
  const selectedOption = findMetricOption(form.metricKey);
  const canonicalUnit: CanonicalUnit =
    form.metricKey === 'custom' ? form.customUnit : (selectedOption?.unit ?? 'cm');
  const unitLabel = displayUnitLabel(
    form.metricKey === 'custom' ? `custom:${form.customName || 'x'}` : form.metricKey,
    canonicalUnit,
    draftUnits,
  );

  const filteredMetrics = metricsInCategory(activeCategory, form.metricKey);

  const touch = () => {
    setError(null);
  };

  const onSave = async () => {
    if (form.metricKey === 'custom' && loadingMetrics) return;
    if (!measurementFormHasContent(form)) {
      hapticError();
      setError(t('Enter a value before saving.'));
      return;
    }
    const rangeError = measurementRangeError(form, draftUnits);
    if (rangeError) {
      hapticError();
      announceIfRepeated(rangeError, error);
      setError(rangeError);
      return;
    }
    const payload = toCreatePayload(form, draftUnits, data?.latestByMetric);
    if (!payload) {
      hapticError();
      setError(t('Enter a valid number.'));
      return;
    }
    setError(null);
    const savedForm = formId.current;
    try {
      await createMutation.mutateAsync(payload);
      if (formId.current !== savedForm) return;
      hapticSuccess();
      // The next entry can be typed in already.
      if (latestForm.current !== form) return;
      setForm(emptyMeasurementForm(form.metricKey));
      onClose();
    } catch (err) {
      if (formId.current !== savedForm) return;
      hapticError();
      setError(friendlyError(err, t('Save failed')));
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <SheetKeyboardView style={{ flex: 1 }}>
        {/* Backdrop is a sibling, not a parent: a Pressable ancestor of the ScrollView
            swallows drags that start on card content on Android (CW-620). */}
        <View className="flex-1 justify-end bg-black/60">
          <Pressable
            className="flex-1"
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel={t('Dismiss')}
          />
          <SheetBody
            className="rounded-t-3xl bg-surface px-6 pb-10 pt-4"
            style={{ maxHeight: '85%', minHeight: 0, flexShrink: 1 }}
          >
            <View className="mb-4 h-1 w-10 self-center rounded-full bg-border-strong" />

            <View className="mb-3 flex-row items-center justify-between">
              <Text accessibilityRole="header" className="text-xl font-bold text-text-primary">
                {t('Add Measurement')}
              </Text>
              <Pressable
                accessibilityRole="button"
                hitSlop={8}
                onPress={onClose}
                className="p-1 active:opacity-70"
              >
                <Text className="text-base font-semibold text-text-muted">{t('Cancel')}</Text>
              </Pressable>
            </View>

            {/* flexShrink lets the scroll area compress when maxHeight caps the sheet
                (default flexShrink is 0 in Yoga, which would overflow instead). */}
            <ScrollView keyboardShouldPersistTaps="handled" style={{ flexShrink: 1 }}>
              {/* Category Selector */}
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                className="mb-3 flex-row"
              >
                <View className="flex-row gap-2">
                  {METRIC_CATEGORIES.map((cat) => {
                    const active = activeCategory === cat.id;
                    return (
                      <Pressable
                        hitSlop={{ top: 6, bottom: 6 }}
                        accessibilityRole="tab"
                        accessibilityState={{ selected: active }}
                        key={cat.id}
                        className="rounded-full px-3 py-1.5 active:opacity-80"
                        style={{
                          backgroundColor: active ? theme.borderStrong : theme.border,
                        }}
                        onPress={() => {
                          hapticLight();
                          setActiveCategory(cat.id);
                        }}
                      >
                        <Text
                          className={`text-xs font-semibold ${
                            active ? 'text-text-primary' : 'text-text-muted'
                          }`}
                        >
                          {cat.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </ScrollView>

              {/* Metric Option Grid */}
              <View className="mb-4 flex-row flex-wrap gap-2">
                {filteredMetrics.map((metric) => {
                  const active = form.metricKey === metric.key;
                  return (
                    <Pressable
                      hitSlop={{ top: 6, bottom: 6 }}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: active }}
                      key={metric.key}
                      className="rounded-full border px-3 py-2 active:opacity-80"
                      style={
                        active
                          ? {
                              borderColor: theme.brand,
                              backgroundColor: `${theme.brand}1a`,
                            }
                          : {
                              borderColor: theme.borderStrong,
                              backgroundColor: theme.card,
                            }
                      }
                      onPress={() => {
                        hapticLight();
                        touch();
                        setForm((prev) => selectMetric(prev, metric.key));
                      }}
                    >
                      <Text
                        className={`text-xs font-semibold ${
                          active ? 'text-brand' : 'text-text-primary'
                        }`}
                      >
                        {metric.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {/* Custom Metric Form */}
              {form.metricKey === 'custom' ? (
                <View className="mb-4">
                  <Text className="mb-1 text-xs text-text-muted">{t('Custom Metric Name')}</Text>
                  <TextInput
                    accessibilityLabel={t('Custom Metric Name')}
                    className="mb-3 rounded-xl border border-border-control bg-card px-4 py-3 text-base text-text-primary"
                    placeholderTextColor={theme.textMuted}
                    placeholder={t('e.g. Left bicep flexed')}
                    value={form.customName}
                    onChangeText={(text) => {
                      touch();
                      setForm((prev) => ({ ...prev, customName: text }));
                    }}
                  />

                  <Text className="mb-2 text-xs text-text-muted">{t('Unit Type')}</Text>
                  <View className="flex-row flex-wrap gap-2">
                    {CUSTOM_UNIT_OPTIONS.map((option) => {
                      const active = form.customUnit === option.value;
                      return (
                        <Pressable
                          hitSlop={{ top: 6, bottom: 6 }}
                          accessibilityRole="radio"
                          accessibilityState={{ checked: form.customUnit === option.value }}
                          key={option.value}
                          className="rounded-full border px-3 py-1.5"
                          style={
                            active
                              ? {
                                  borderColor: theme.brand,
                                  backgroundColor: `${theme.brand}1a`,
                                }
                              : { borderColor: theme.borderStrong }
                          }
                          onPress={() => {
                            touch();
                            setForm((prev) => ({ ...prev, customUnit: option.value }));
                          }}
                        >
                          <Text
                            className={`text-xs font-semibold ${
                              active ? 'text-brand' : 'text-text-primary'
                            }`}
                          >
                            {option.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              ) : null}

              {/* Value Input */}
              <View className="mb-4">
                <Text className="mb-1 text-xs font-semibold text-text-muted">
                  {t('Value ({unitLabel})', { unitLabel })}
                </Text>
                <TextInput
                  accessibilityLabel={t('Value ({unitLabel})', { unitLabel })}
                  className="rounded-xl border border-border-control bg-card px-4 py-3 text-base font-semibold text-text-primary"
                  placeholderTextColor={theme.textMuted}
                  placeholder={
                    form.metricKey === 'weight'
                      ? prefersImperialMass(draftUnits.weightUnits)
                        ? '165'
                        : '75'
                      : '0'
                  }
                  value={form.value}
                  onChangeText={(text) => {
                    touch();
                    setForm((prev) => ({ ...prev, value: text }));
                  }}
                  keyboardType="decimal-pad"
                />
                {form.metricKey === 'weight' ? (
                  <Text className="mt-1 text-xs text-text-muted">
                    {t('Using profile unit ({weightUnit}).', {
                      weightUnit: weightUnitLabel(draftUnits.weightUnits),
                    })}
                  </Text>
                ) : null}
              </View>

              {/* Notes */}
              <View className="mb-4">
                <Text className="mb-1 text-xs font-semibold text-text-muted">
                  {t('Notes (optional)')}
                </Text>
                <TextInput
                  accessibilityLabel={t('Notes (optional)')}
                  className="rounded-xl border border-border-control bg-card px-4 py-3 text-base text-text-primary"
                  placeholderTextColor={theme.textMuted}
                  placeholder={t('Morning, post-ride, fasting…')}
                  value={form.notes}
                  onChangeText={(text) => {
                    touch();
                    setForm((prev) => ({ ...prev, notes: text }));
                  }}
                />
              </View>

              {error ? (
                <Text accessibilityLiveRegion="polite" className="mb-3 text-xs text-danger">
                  {error}
                </Text>
              ) : null}

              <Button
                className="mt-2"
                label={t('Save Measurement')}
                loading={createMutation.isPending}
                disabled={
                  !measurementFormHasContent(form) ||
                  (form.metricKey === 'custom' && loadingMetrics)
                }
                onPress={() => void onSave()}
              />
            </ScrollView>
          </SheetBody>
        </View>
      </SheetKeyboardView>
    </Modal>
  );
}
