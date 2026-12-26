/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md · designed-as-app */
import { useAnnounce } from '@/src/hooks/useAnnounce';
import { Stack, router, useLocalSearchParams, type Href } from 'expo-router';
import { useMemo, useState, type RefObject } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import type { ViewInstance } from 'react-native';

import { friendlyError, refusalMessage } from '@/src/api/errors';
import { useAuth } from '@/src/auth/AuthContext';
import { Button } from '@/src/components/Button';
import { announceRepeatedErrors, FieldError, fieldBorder } from '@/src/components/FieldError';
import { DetailSkeleton } from '@/src/components/Skeleton';
import {
  convertPaceText,
  displaySportName,
  editedThresholds,
  formFromSportProfile,
  paceUnitForSport,
  showThresholdPace,
  sportThresholdErrors,
  sportSettingsWebPath,
  thresholdPaceFieldLabel,
  thresholdPaceHelperText,
} from '@/src/features/sports/mapSports';
import type { SportProfile, SportThresholdFormValues } from '@/src/features/sports/types';
import { usePatchSportThresholds, useSportProfilesQuery } from '@/src/features/sports/useSports';
import { useAthleteProfileQuery } from '@/src/features/profile/useProfile';
import { useKeyboardOverlap } from '@/src/hooks/useKeyboardOverlap';
import { hapticError, hapticSuccess } from '@/src/lib/haptics';
import { useThemeColors } from '@/src/theme/useThemeColors';
import { openInstanceWeb } from '@/src/features/account/openInstanceWeb';
import { APP_HREFS } from '@/src/linking/appHrefs';
import { t } from '@/src/i18n';

export default function SportProfileEditorScreen() {
  const params = useLocalSearchParams<{ id?: string }>();
  const profileId = typeof params.id === 'string' ? decodeURIComponent(params.id) : '';
  const { instanceUrl } = useAuth();
  const {
    data: profiles,
    isLoading,
    isPaused,
    isError,
    error,
    failureReason,
    refetch,
  } = useSportProfilesQuery();
  const { containerRef, overlap } = useKeyboardOverlap();

  const profile = useMemo(
    () => profiles?.find((item) => item.id === profileId) ?? null,
    [profiles, profileId],
  );

  const title = profile ? displaySportName(profile) : t('Sport profile');

  return (
    <>
      <Stack.Screen options={{ title, headerShown: true }} />
      {isLoading && !profiles ? (
        <DetailSkeleton />
      ) : (isError || isPaused) && !profiles ? (
        <View className="content-column flex-1 bg-surface px-6 pt-6">
          <Text className="text-danger">
            {friendlyError(error ?? failureReason, t('Failed to load sport profiles'))}
          </Text>
          <Pressable
            accessibilityRole="button"
            className="mt-4"
            hitSlop={8}
            onPress={() => void refetch()}
          >
            <Text className="font-semibold text-brand">{t('Retry')}</Text>
          </Pressable>
        </View>
      ) : !profile ? (
        <View className="content-column flex-1 bg-surface px-6 pt-6">
          <Text className="text-base text-text-muted">
            {t('This sport profile is no longer available.')}
          </Text>
          <Pressable
            accessibilityRole="button"
            className="mt-4"
            hitSlop={8}
            onPress={() => router.replace(APP_HREFS.settingsSports as Href)}
          >
            <Text className="font-semibold text-brand">{t('Back to Sports')}</Text>
          </Pressable>
        </View>
      ) : (
        <SportProfileForm
          key={profile.id}
          profile={profile}
          instanceUrl={instanceUrl}
          containerRef={containerRef}
          overlap={overlap}
        />
      )}
    </>
  );
}

function SportProfileForm({
  profile,
  instanceUrl,
  containerRef,
  overlap,
}: {
  profile: SportProfile;
  instanceUrl: string | null;
  containerRef: RefObject<ViewInstance | null>;
  overlap: number;
}) {
  const saveMutation = usePatchSportThresholds();
  const { data: athlete } = useAthleteProfileQuery();
  const includePace = showThresholdPace(profile);
  // The unit the stored m/s value is rendered in and typed back against (CW-483).
  const paceUnit = paceUnitForSport(profile, athlete?.distanceUnits);
  // Only what was typed: the other fields follow the profile, which can still be refreshed.
  const [edits, setEdits] = useState<Partial<SportThresholdFormValues>>({});
  const values = { ...formFromSportProfile(profile, paceUnit), ...edits };
  const [errors, setErrors] = useState<Partial<Record<keyof SportThresholdFormValues, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  useAnnounce(formError);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  useAnnounce(successMessage);
  const [renderedPaceUnit, setRenderedPaceUnit] = useState(paceUnit);

  // The athlete profile (and therefore the unit) can resolve after first render. A pace the
  // athlete already typed was meant in the old unit.
  if (paceUnit !== renderedPaceUnit) {
    setRenderedPaceUnit(paceUnit);
    if (edits.thresholdPace !== undefined) {
      setEdits({
        ...edits,
        thresholdPace: convertPaceText(edits.thresholdPace, renderedPaceUnit, paceUnit),
      });
    }
  }

  const patch = <K extends keyof SportThresholdFormValues>(
    key: K,
    value: SportThresholdFormValues[K],
  ) => {
    setFormError(null);
    setSuccessMessage(null);
    setErrors((prev) => ({ ...prev, [key]: undefined }));
    setEdits((prev) => ({ ...prev, [key]: value }));
  };

  const openWeb = async () => {
    await openInstanceWeb(instanceUrl, sportSettingsWebPath());
  };

  const onSave = async () => {
    setFormError(null);
    setSuccessMessage(null);
    const found = sportThresholdErrors(profile, values, paceUnit);
    announceRepeatedErrors(found, errors);
    setErrors(found);
    if (Object.keys(found).length > 0) {
      hapticError();
      return;
    }
    const edited = editedThresholds(profile, values, paceUnit);
    try {
      await saveMutation.mutateAsync({ profile, patch: edited });
      hapticSuccess();
      setEdits({});
      setSuccessMessage(t('Thresholds saved.'));
    } catch (err) {
      hapticError();
      setFormError(refusalMessage(err, t('Failed to save sport profile')));
    }
  };

  const title = displaySportName(profile);

  return (
    <View ref={containerRef} className="flex-1 bg-surface">
      <ScrollView
        className="flex-1"
        contentContainerClassName="content-column px-6 pt-4"
        contentContainerStyle={{ paddingBottom: 40 + overlap }}
        keyboardShouldPersistTaps="handled"
      >
        <Text accessibilityRole="header" className="text-2xl font-semibold text-text-primary">
          {title}
        </Text>
        <Text className="mt-2 text-sm text-text-muted">{t('Edit thresholds for this sport.')}</Text>

        <Field
          label={t('FTP (W)')}
          value={values.ftp}
          error={errors.ftp}
          onChangeText={(text) => patch('ftp', text)}
          keyboardType="number-pad"
          editable={!saveMutation.isPending}
        />
        <Field
          label={t('LTHR (bpm)')}
          value={values.lthr}
          error={errors.lthr}
          onChangeText={(text) => patch('lthr', text)}
          keyboardType="number-pad"
          editable={!saveMutation.isPending}
        />
        <Field
          label={t('Max HR (bpm)')}
          value={values.maxHr}
          error={errors.maxHr}
          onChangeText={(text) => patch('maxHr', text)}
          keyboardType="number-pad"
          editable={!saveMutation.isPending}
        />
        {includePace ? (
          <Field
            label={thresholdPaceFieldLabel(paceUnit)}
            value={values.thresholdPace}
            error={errors.thresholdPace}
            onChangeText={(text) => patch('thresholdPace', text)}
            // The decimal pad of iOS has no colon.
            keyboardType="numbers-and-punctuation"
            editable={!saveMutation.isPending}
            placeholder={t('e.g. {example}', {
              example: paceUnit === 'per-100m' ? '1:45' : '5:15',
            })}
            helperText={thresholdPaceHelperText(paceUnit)}
          />
        ) : null}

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
          label={t('Save thresholds')}
          onPress={() => void onSave()}
          loading={saveMutation.isPending}
        />

        <Pressable
          accessibilityRole="link"
          className="mt-3 items-center rounded-xl border border-border-strong py-3.5 active:opacity-80"
          onPress={() => void openWeb()}
        >
          <Text className="text-base font-semibold text-text-primary">
            {t('Open Sport Settings')}
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          className="mt-3 items-center rounded-xl border border-border-strong py-3.5 active:opacity-80"
          onPress={() => router.back()}
        >
          <Text className="text-base font-semibold text-text-primary">{t('Cancel')}</Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}

function Field({
  label,
  value,
  error,
  onChangeText,
  keyboardType,
  editable,
  placeholder,
  helperText,
}: {
  label: string;
  value: string;
  error?: string;
  onChangeText: (text: string) => void;
  keyboardType: 'numbers-and-punctuation' | 'number-pad';
  editable: boolean;
  placeholder?: string;
  helperText?: string;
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
        placeholder={placeholder}
        placeholderTextColor={theme.textMuted}
      />
      <FieldError message={error} />
      {helperText ? <Text className="mt-1 text-xs text-text-muted">{helperText}</Text> : null}
    </View>
  );
}
