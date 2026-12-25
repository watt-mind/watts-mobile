/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md · designed-as-app */
import { useAnnounce } from '@/src/hooks/useAnnounce';
import { Stack } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-screens/experimental';

import { friendlyError } from '@/src/api/errors';
import { useAuth } from '@/src/auth/AuthContext';
import { Button } from '@/src/components/Button';
import { DetailSkeleton } from '@/src/components/Skeleton';
import { aiPersonaOptions, profileSettingsWebPath } from '@/src/features/profile/mapProfile';
import {
  useAiSettingsAvailableQuery,
  useAiSettingsLiteQuery,
  useAthleteProfileQuery,
  usePatchCoachIdentity,
} from '@/src/features/profile/useProfile';
import type { AiPersona, AiSettingsLite, AthleteProfile } from '@/src/features/profile/types';
import { hapticError, hapticLight, hapticSuccess } from '@/src/lib/haptics';
import { keepEdits } from '@/src/lib/keepEdits';
import { useThemeColors } from '@/src/theme/useThemeColors';
import { openInstanceWeb } from '@/src/features/account/openInstanceWeb';
import { useTabScrollPadding } from '@/src/hooks/useTabScrollPadding';
import { t } from '@/src/i18n';

function identityFields(profile: AthleteProfile) {
  return { nickname: profile.nickname ?? '', aiContext: profile.aiContext ?? '' };
}

function personaFields({ aiPersona, aiRequireToolApproval }: AiSettingsLite) {
  return { aiPersona, aiRequireToolApproval };
}

export default function CoachIdentityScreen() {
  const theme = useThemeColors();
  const tabBottomPad = useTabScrollPadding();

  const { instanceUrl } = useAuth();
  const profileQuery = useAthleteProfileQuery();
  const availableQuery = useAiSettingsAvailableQuery();
  const aiAvailable = availableQuery.data === true;
  const aiQuery = useAiSettingsLiteQuery(aiAvailable);
  const saveMutation = usePatchCoachIdentity();

  const [nickname, setNickname] = useState('');
  const [aiContext, setAiContext] = useState('');
  const [persona, setPersona] = useState<AiPersona>('Supportive');
  const [requireToolApproval, setRequireToolApproval] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  useAnnounce(formError);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  useAnnounce(successMessage);
  const [previousProfile, setPreviousProfile] = useState<AthleteProfile | undefined>();
  const [previousAi, setPreviousAi] = useState<AiSettingsLite | undefined>();

  // Guarded render-time sync from query data (React derived-state pattern).
  // A profile from the offline cache lacks the context; saving from it would erase the text.
  const profile = profileQuery.data?.aiContext === undefined ? undefined : profileQuery.data;
  if (profile && profile !== previousProfile) {
    const next = keepEdits(
      { nickname, aiContext },
      previousProfile && identityFields(previousProfile),
      identityFields(profile),
    );
    setPreviousProfile(profile);
    setNickname(next.nickname);
    setAiContext(next.aiContext);
  }
  if (aiQuery.data && aiQuery.data !== previousAi) {
    const next = keepEdits(
      { aiPersona: persona, aiRequireToolApproval: requireToolApproval },
      previousAi && personaFields(previousAi),
      personaFields(aiQuery.data),
    );
    setPreviousAi(aiQuery.data);
    setPersona(next.aiPersona);
    setRequireToolApproval(next.aiRequireToolApproval);
  }

  const openWebAiSettings = async () => {
    await openInstanceWeb(instanceUrl, '/settings/ai');
  };

  const openWebProfile = async () => {
    await openInstanceWeb(instanceUrl, profileSettingsWebPath());
  };

  const onSave = async () => {
    setFormError(null);
    setSuccessMessage(null);
    try {
      const { aiError } = await saveMutation.mutateAsync({
        profile: {
          nickname: nickname.trim() || null,
          aiContext: aiContext.trim() || null,
        },
        aiAvailable,
        ai: aiQuery.data
          ? {
              aiPersona: persona,
              aiRequireToolApproval: requireToolApproval,
            }
          : undefined,
      });
      // As saved, so that the fields count as unedited again.
      setNickname(nickname.trim());
      setAiContext(aiContext.trim());
      if (aiError) {
        hapticError();
        setFormError(
          t(
            'Your nickname and About me are saved, but the persona and tool approval are not. Try again.',
          ),
        );
        return;
      }
      hapticSuccess();
      setSuccessMessage(t('Coach persona saved.'));
    } catch (err) {
      hapticError();
      setFormError(friendlyError(err, t('Failed to save coach identity')));
    }
  };

  // Without a connection a query waits for one after the first failure, without an error.
  const aiMissing = aiAvailable && !aiQuery.data;
  const loading =
    (profileQuery.isFetching && !profile) ||
    (availableQuery.data === undefined && availableQuery.isFetching) ||
    (aiMissing && aiQuery.isFetching);

  const loadError = !profile || availableQuery.data === undefined || aiMissing;

  const pending = saveMutation.isPending;

  return (
    <>
      <Stack.Screen options={{ title: t('Coach persona'), headerShown: true }} />
      <SafeAreaView style={{ flex: 1, backgroundColor: theme.surface }}>
        {loading ? (
          <DetailSkeleton />
        ) : loadError ? (
          <View className="content-column flex-1 bg-surface px-6 pt-6">
            <Text className="text-danger">
              {friendlyError(
                profileQuery.failureReason ?? availableQuery.failureReason ?? aiQuery.failureReason,
                t('Failed to load coach identity'),
              )}
            </Text>
            <Button
              className="mt-4"
              label={t('Try again')}
              onPress={() => {
                void profileQuery.refetch();
                void availableQuery.refetch();
                if (aiAvailable) void aiQuery.refetch();
              }}
            />
          </View>
        ) : (
          <ScrollView
            className="flex-1 bg-surface"
            contentContainerClassName="content-column px-6 pt-4"
            contentContainerStyle={{ paddingBottom: tabBottomPad }}
            keyboardShouldPersistTaps="handled"
          >
            <Text accessibilityRole="header" className="text-2xl font-semibold text-text-primary">
              {t('Coach persona')}
            </Text>
            <Text className="mt-1 text-sm text-text-muted">
              {t('How Coach Watts addresses you and behaves in chat.')}
            </Text>

            <View className="mt-6">
              <Text className="text-xs uppercase tracking-wide text-text-muted">
                {t('Nickname')}
              </Text>
              <TextInput
                accessibilityLabel={t('Nickname')}
                className="mt-2 rounded-xl border border-border-control bg-card px-4 py-3 text-base text-text-primary"
                value={nickname}
                onChangeText={setNickname}
                editable={!pending}
                placeholder={t('What should Coach call you?')}
                placeholderTextColor={theme.textMuted}
                maxLength={50}
              />
            </View>

            <View className="mt-5">
              <Text className="text-xs uppercase tracking-wide text-text-muted">
                {t('About me')}
              </Text>
              <TextInput
                accessibilityLabel={t('About me')}
                className="mt-2 min-h-[120px] rounded-xl border border-border-control bg-card px-4 py-3 text-base text-text-primary"
                value={aiContext}
                onChangeText={setAiContext}
                editable={!pending}
                placeholder={t('Context Coach should remember (goals, constraints, preferences)')}
                placeholderTextColor={theme.textMuted}
                multiline
                textAlignVertical="top"
              />
            </View>

            {aiAvailable ? (
              <>
                <View className="mt-6">
                  <Text className="text-xs uppercase tracking-wide text-text-muted">
                    {t('Persona')}
                  </Text>
                  <View className="mt-3 flex-row flex-wrap gap-2">
                    {aiPersonaOptions().map((option) => {
                      const selected = option.value === persona;
                      return (
                        <Pressable
                          hitSlop={{ top: 6, bottom: 6 }}
                          key={option.value}
                          accessibilityRole="radio"
                          accessibilityState={{ checked: selected }}
                          disabled={pending}
                          className={`rounded-lg px-3 py-2 ${
                            selected ? 'bg-brand-action' : 'border border-border-strong bg-card'
                          } ${pending ? 'opacity-50' : 'active:opacity-80'}`}
                          onPress={() => {
                            hapticLight();
                            setPersona(option.value);
                          }}
                        >
                          <Text
                            className={`text-sm font-medium ${
                              selected ? 'text-on-brand' : 'text-text-primary'
                            }`}
                          >
                            {option.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                <View className="mt-6 flex-row items-center justify-between rounded-xl border border-border bg-card px-4 py-4">
                  <View className="mr-4 flex-1">
                    <Text className="text-base font-semibold text-text-primary">
                      {t('Require tool approval')}
                    </Text>
                    <Text className="mt-1 text-sm leading-5 text-text-muted">
                      {t('Ask before Coach runs tools that change your data.')}
                    </Text>
                  </View>
                  <Switch
                    accessibilityLabel={t('Require tool approval')}
                    trackColor={{ false: theme.borderStrong, true: theme.brandAction }}
                    thumbColor={theme.onBrand}
                    value={requireToolApproval}
                    onValueChange={(val) => {
                      hapticLight();
                      setRequireToolApproval(val);
                    }}
                    disabled={pending}
                  />
                </View>
              </>
            ) : (
              <View className="mt-6 rounded-xl border border-border bg-card px-4 py-4">
                <Text className="text-base font-semibold text-text-primary">
                  {t('Persona & tool approval')}
                </Text>
                <Text className="mt-1 text-sm leading-5 text-text-muted">
                  {t(
                    'These preferences need a server update before they can be edited in the app. Open AI Coach settings for now — nickname and About me still save here.',
                  )}
                </Text>
                <Pressable
                  hitSlop={12}
                  accessibilityRole="link"
                  className="mt-3 self-start active:opacity-80"
                  onPress={() => void openWebAiSettings()}
                >
                  <Text className="text-sm font-medium text-brand">{t('Open AI settings')}</Text>
                </Pressable>
              </View>
            )}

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
              label={t('Save')}
              loading={pending}
              onPress={() => void onSave()}
            />

            <Pressable
              accessibilityRole="link"
              className="mt-3 items-center rounded-xl border border-border-strong py-3.5 active:opacity-80"
              onPress={() => void openWebProfile()}
            >
              <Text className="text-base font-semibold text-text-primary">
                {t('Open Profile Settings')}
              </Text>
            </Pressable>
          </ScrollView>
        )}
      </SafeAreaView>
    </>
  );
}
