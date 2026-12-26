/* Hallmark · pre-emit critique: P5 H4 E5 S5 R5 V4 */
import { useAnnounce } from '@/src/hooks/useAnnounce';
/* Hallmark · genre: modern-minimal · macrostructure: Workbench · design-system: docs/DESIGN.md · designed-as-app */
import { useQueryClient } from '@tanstack/react-query';
import { Stack, router, type Href } from 'expo-router';
import { useState } from 'react';
import { Alert, ScrollView, Text, TextInput, View } from 'react-native';

import { friendlyError, refusalMessage } from '@/src/api/errors';
import { isAuthCancellation } from '@/src/auth/authErrors';
import { useAuth } from '@/src/auth/AuthContext';
import { AnimatedPressable } from '@/src/components/AnimatedPressable';
import { AppIcon, type IconName } from '@/src/components/AppIcon';
import { Button } from '@/src/components/Button';
import { announceRepeatedErrors, FieldError, fieldBorder } from '@/src/components/FieldError';
import { Skeleton, SkeletonScreen } from '@/src/components/Skeleton';
import { openInstanceWeb } from '@/src/features/account/openInstanceWeb';
import { convertWeightText } from '@/src/features/log/mapLogForm';
import { GoalsLiteSection } from '@/src/features/goals/GoalsLiteSection';
import { AthleteProfileOverview } from '@/src/features/profile/AthleteProfileOverview';
import {
  athleteProfileWebPath,
  clearedMetrics,
  editedMetrics,
  emptyAthleteForm,
  formFromAthleteProfile,
  metricErrors,
  patchHasFields,
  profileSettingsWebPath,
  toAthleteMetricsPatch,
  weightUnitLabel,
} from '@/src/features/profile/mapProfile';
import type { AthleteMetricsFormValues, WeightUnits } from '@/src/features/profile/types';
import { useAthleteProfileQuery, usePatchAthleteMetrics } from '@/src/features/profile/useProfile';
import { useKeyboardOverlap } from '@/src/hooks/useKeyboardOverlap';
import { hapticError, hapticLight, hapticSuccess } from '@/src/lib/haptics';
import { APP_HREFS } from '@/src/linking/appHrefs';
import { useThemeColors } from '@/src/theme/useThemeColors';
import { t } from '@/src/i18n';

export default function AthleteMetricsScreen() {
  const theme = useThemeColors();

  const queryClient = useQueryClient();
  const { instanceUrl, refreshUser, updateAccess } = useAuth();
  const { data, isLoading, isPaused, isError, error, failureReason, refetch } =
    useAthleteProfileQuery();
  const saveMutation = usePatchAthleteMetrics();
  const { containerRef, overlap } = useKeyboardOverlap();

  const [draft, setDraft] = useState<{
    edits: Partial<AthleteMetricsFormValues>;
    units: WeightUnits;
  }>({ edits: {}, units: data?.weightUnits ?? 'Kilograms' });
  // The unit can change while a new weight is typed: keep the weight, restated in its unit.
  if (data && draft.units !== data.weightUnits) {
    const { weight, ...others } = draft.edits;
    setDraft({
      units: data.weightUnits,
      edits:
        weight === undefined
          ? others
          : { ...others, weight: convertWeightText(weight, draft.units, data.weightUnits) },
    });
  }
  const loaded = data ? formFromAthleteProfile(data) : emptyAthleteForm();
  const values = { ...loaded, ...draft.edits };
  const [errors, setErrors] = useState<Partial<AthleteMetricsFormValues>>({});
  const [formError, setFormError] = useState<string | null>(null);
  useAnnounce(formError);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  useAnnounce(successMessage);
  const [metricsOpen, setMetricsOpen] = useState(false);

  const patch = <K extends keyof AthleteMetricsFormValues>(
    key: K,
    value: AthleteMetricsFormValues[K],
  ) => {
    setFormError(null);
    setSuccessMessage(null);
    setErrors((prev) => ({ ...prev, [key]: undefined }));
    setDraft((prev) => ({ ...prev, edits: { ...prev.edits, [key]: value } }));
  };

  const openWebSettings = async () => {
    await openInstanceWeb(instanceUrl, profileSettingsWebPath());
  };

  const openWebReport = async () => {
    await openInstanceWeb(instanceUrl, athleteProfileWebPath());
  };

  const onSave = async () => {
    if (!data) return;
    setFormError(null);
    setSuccessMessage(null);

    const found = metricErrors(values, loaded, data.weightUnits);
    announceRepeatedErrors(found, errors);
    setErrors(found);
    if (Object.keys(found).length > 0) {
      hapticError();
      return;
    }

    const cleared = clearedMetrics(values, loaded);
    const body = {
      ...toAthleteMetricsPatch(editedMetrics(values, loaded), data.weightUnits),
      ...cleared,
    };
    if (!patchHasFields(body)) {
      hapticError();
      setFormError(t('Enter at least one metric to save.'));
      return;
    }

    try {
      const saved = formFromAthleteProfile(await saveMutation.mutateAsync(body));
      setDraft((prev) => ({ ...prev, edits: {} }));
      if (Object.keys(cleared).some((key) => saved[key as keyof typeof cleared])) {
        setFormError(t('Your Coach Watts server kept a value that you cleared.'));
        hapticError();
      } else {
        setSuccessMessage(t('Metrics saved.'));
        hapticSuccess();
      }
      try {
        await refreshUser();
      } catch {
        // userinfo refresh is best-effort; save already succeeded
      }
    } catch (err) {
      hapticError();
      setFormError(refusalMessage(err, t('Failed to save metrics')));
    }
  };

  const unit = data ? weightUnitLabel(data.weightUnits) : 'kg';
  const pending = saveMutation.isPending;

  return (
    <>
      <Stack.Screen options={{ title: t('Athlete'), headerShown: true }} />
      {isLoading && !data ? (
        <AthleteScreenSkeleton />
      ) : (isError || isPaused) && !data ? (
        <View className="content-column flex-1 bg-surface px-6 pt-6">
          <View className="rounded-xl border border-danger/40 bg-tint-error px-4 py-4">
            <Text className="text-sm text-danger">
              {friendlyError(error ?? failureReason, t('Failed to load profile'))}
            </Text>
            <AnimatedPressable
              accessibilityRole="button"
              accessibilityLabel={t('Retry loading profile')}
              className="mt-3 self-start"
              hitSlop={8}
              onPress={() => {
                hapticLight();
                void refetch();
              }}
            >
              <Text className="text-sm font-semibold text-brand">{t('Retry')}</Text>
            </AnimatedPressable>
          </View>
          <Button
            className="mt-4"
            variant="secondary"
            label={t('Open Coach Watts')}
            onPress={() => void openWebReport()}
          />
        </View>
      ) : (
        <View ref={containerRef} testID="athlete-screen" className="flex-1 bg-surface">
          <ScrollView
            className="flex-1"
            contentContainerClassName="content-column px-6 pt-4"
            contentContainerStyle={{ paddingBottom: 40 + overlap }}
            keyboardShouldPersistTaps="handled"
          >
            {data ? (
              <AthleteProfileOverview
                profile={data}
                onOpenWebReport={() => void openWebReport()}
                // Scope drift: ask for the new access in place, never sign the athlete out for this
                // (issue 059).
                onReauth={() =>
                  void updateAccess()
                    .then(() => queryClient.invalidateQueries())
                    .catch((err: unknown) => {
                      if (isAuthCancellation(err)) return;
                      Alert.alert(friendlyError(err, t('Could not update access')));
                    })
                }
              />
            ) : null}

            <GoalsLiteSection />

            <View className="mt-8">
              <AnimatedPressable
                accessibilityRole="button"
                accessibilityState={{ expanded: metricsOpen }}
                accessibilityLabel={metricsOpen ? t('Hide edit metrics') : t('Show edit metrics')}
                className="flex-row items-center justify-between py-1"
                hitSlop={8}
                onPress={() => {
                  hapticLight();
                  setMetricsOpen((open) => !open);
                }}
              >
                <Text
                  accessibilityRole="header"
                  className="text-xl font-semibold text-text-primary"
                >
                  {t('Edit metrics')}
                </Text>
                <AppIcon
                  name={metricsOpen ? 'caret-down' : 'caret-right'}
                  size={18}
                  tintColor={theme.textMuted}
                />
              </AnimatedPressable>

              {metricsOpen ? (
                <View className="mt-2">
                  <Text className="text-sm text-text-muted">
                    {t(
                      'Your default sport profile. Per-sport thresholds live under Sports & thresholds, below.',
                    )}
                  </Text>

                  <Field
                    label={t('Weight ({unit})', { unit })}
                    value={values.weight}
                    error={errors.weight}
                    onChangeText={(text) => patch('weight', text)}
                    keyboardType="decimal-pad"
                    editable={!pending}
                  />
                  <Field
                    label={t('FTP (W)')}
                    value={values.ftp}
                    error={errors.ftp}
                    onChangeText={(text) => patch('ftp', text)}
                    keyboardType="number-pad"
                    editable={!pending}
                  />
                  <Field
                    label={t('Max HR (bpm)')}
                    value={values.maxHr}
                    error={errors.maxHr}
                    onChangeText={(text) => patch('maxHr', text)}
                    keyboardType="number-pad"
                    editable={!pending}
                  />
                  <Field
                    label={t('LTHR (bpm)')}
                    value={values.lthr}
                    error={errors.lthr}
                    onChangeText={(text) => patch('lthr', text)}
                    keyboardType="number-pad"
                    editable={!pending}
                  />

                  {formError ? (
                    <View className="mt-4 rounded-xl border border-danger/40 bg-tint-error px-4 py-3">
                      <Text accessibilityLiveRegion="polite" className="text-sm text-danger">
                        {formError}
                      </Text>
                    </View>
                  ) : null}
                  {successMessage ? (
                    <Text accessibilityLiveRegion="polite" className="mt-4 text-sm text-success">
                      {successMessage}
                    </Text>
                  ) : null}

                  <Button
                    className="mt-6"
                    label={t('Save metrics')}
                    loading={pending}
                    onPress={() => void onSave()}
                  />
                </View>
              ) : (
                <Text className="mt-2 text-sm text-text-muted">
                  {t('Weight, FTP, and heart-rate defaults — expand to edit.')}
                </Text>
              )}
            </View>

            <View className="mt-10 border-t border-border pt-6">
              <LinkRow
                testID="athlete-sports"
                icon="person-simple-run"
                title={t('Sports & thresholds')}
                detail={t('Per-sport FTP, LTHR, Max HR')}
                onPress={() => router.push(APP_HREFS.settingsSports as Href)}
              />
              <LinkRow
                icon="globe"
                title={t('Manage full profile on the web')}
                detail={t('Zones, history & everything else')}
                isExternal
                onPress={() => void openWebSettings()}
              />
            </View>
          </ScrollView>
        </View>
      )}
    </>
  );
}

/** Bottom-of-screen navigation rows: the two places that own the rest of the profile. */
function LinkRow({
  icon,
  title,
  detail,
  onPress,
  isExternal = false,
  testID,
}: {
  icon: IconName;
  title: string;
  detail: string;
  onPress: () => void;
  isExternal?: boolean;
  testID?: string;
}) {
  const theme = useThemeColors();
  return (
    <AnimatedPressable
      testID={testID}
      accessibilityRole={isExternal ? 'link' : 'button'}
      accessibilityLabel={title}
      accessibilityValue={{ text: detail }}
      className="flex-row items-center py-3"
      hitSlop={8}
      onPress={() => {
        hapticLight();
        onPress();
      }}
    >
      <View className="mr-3 h-5 w-5 items-center justify-center">
        <AppIcon name={icon} size={18} tintColor={theme.textMuted} />
      </View>
      <View className="min-w-0 flex-1">
        <Text className="text-base font-medium text-text-primary">{title}</Text>
        <Text className="mt-0.5 text-sm text-text-muted">{detail}</Text>
      </View>
      <AppIcon
        name={isExternal ? 'arrow-up-right' : 'caret-right'}
        size={isExternal ? 13 : 14}
        tintColor={theme.textMuted}
      />
    </AnimatedPressable>
  );
}

function AthleteScreenSkeleton() {
  return (
    <SkeletonScreen>
      <View className="content-column flex-1 bg-surface px-6 pt-4">
        <Skeleton className="h-8 w-2/3" />
        <Skeleton className="mt-2 h-4 w-20" />
        <View className="mt-5 flex-row gap-4">
          <Skeleton className="h-16 w-28 rounded-xl" />
          <View className="flex-1 justify-center gap-2">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-4/5" />
          </View>
        </View>
        <Skeleton className="mt-5 h-20 w-full rounded-xl" />
        <Skeleton className="mt-5 h-36 rounded-xl" />
        <Skeleton className="mt-6 h-28 rounded-2xl" />
        <Skeleton className="mt-8 h-7 w-40" />
      </View>
    </SkeletonScreen>
  );
}

function Field({
  label,
  value,
  error,
  onChangeText,
  keyboardType,
  editable,
}: {
  label: string;
  value: string;
  error?: string;
  onChangeText: (text: string) => void;
  keyboardType: 'decimal-pad' | 'number-pad';
  editable: boolean;
}) {
  const theme = useThemeColors();
  return (
    <View className="mt-5">
      <Text className="text-xs uppercase tracking-wide text-text-muted">{label}</Text>
      <TextInput
        accessibilityLabel={label}
        className={`mt-2 rounded-xl border bg-card px-4 py-3 text-base text-text-primary ${fieldBorder(error)}`}
        value={value}
        onChangeText={onChangeText}
        keyboardType={keyboardType}
        editable={editable}
        placeholderTextColor={theme.textMuted}
      />
      <FieldError message={error} />
    </View>
  );
}
