/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md · designed-as-app */
import { useAnnounce } from '@/src/hooks/useAnnounce';
import { router, Stack, type Href } from 'expo-router';
import { useState } from 'react';
import { Alert, ScrollView, Text, TextInput, View } from 'react-native';

import { refusalMessage } from '@/src/api/errors';
import { showActionSheet } from '@/src/components/ActionSheet';
import { AnimatedPressable } from '@/src/components/AnimatedPressable';
import { BottomSheet } from '@/src/components/BottomSheet';
import { Button } from '@/src/components/Button';
import { ListSkeleton } from '@/src/components/Skeleton';
import {
  BLOCK_WEEKS,
  defaultFocusOf,
  humanizeBlockType,
  humanizeFocus,
  parseBlockWeeks,
} from '@/src/features/plans/formatPlanCopy';
import { useActivePlanQuery, useBlockMutations } from '@/src/features/plans/usePlans';
import { hapticError, hapticLight, hapticSuccess } from '@/src/lib/haptics';
import { APP_HREFS } from '@/src/linking/appHrefs';
import { useThemeColors } from '@/src/theme/useThemeColors';
import { t, tn, tTerm } from '@/src/i18n';

const BLOCK_TYPES = [
  { id: 'BASE', label: t('Base') },
  { id: 'BUILD', label: t('Build') },
  { id: 'PEAK', label: t('Peak') },
  { id: 'RACE', label: t('Race') },
  { id: 'TRANSITION', label: t('Transition') },
] as const;

export default function PlanBlocksScreen() {
  const theme = useThemeColors();
  const plan = useActivePlanQuery();
  const shell = plan.data?.shell;
  const { create, patch, remove, reorder } = useBlockMutations();
  const [error, setError] = useState<string | null>(null);
  useAnnounce(error);
  const [name, setName] = useState('');
  const [type, setType] = useState('BUILD');
  const [weeks, setWeeks] = useState('3');
  const [busy, setBusy] = useState(false);
  const [renameTarget, setRenameTarget] = useState<{ id: string; name: string } | null>(null);
  const [renameValue, setRenameValue] = useState('');

  const blocks = shell?.blocks ?? [];
  const durationWeeks = parseBlockWeeks(weeks);

  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    setBusy(true);
    try {
      await fn();
      hapticSuccess();
    } catch (err) {
      hapticError();
      setError(refusalMessage(err, t('Could not update blocks')));
    } finally {
      setBusy(false);
    }
  };

  const openBlockActions = (index: number) => {
    if (!shell || busy) return;
    const b = blocks[index];
    if (!b) return;
    hapticLight();

    const options = [
      {
        label: t('Rename'),
        onPress: () => {
          setRenameTarget({ id: b.id, name: b.name });
          setRenameValue(b.name);
        },
      },
      ...(index > 0
        ? [
            {
              label: t('Move up'),
              onPress: () => {
                const next = [...blocks];
                const tmp = next[index - 1]!;
                next[index - 1] = next[index]!;
                next[index] = tmp;
                void run(() =>
                  reorder.mutateAsync({
                    planId: shell.id,
                    blocks: next.map((x, i) => ({ id: x.id, order: i + 1 })),
                  }),
                );
              },
            },
          ]
        : []),
      ...(index < blocks.length - 1
        ? [
            {
              label: t('Move down'),
              onPress: () => {
                const next = [...blocks];
                const tmp = next[index + 1]!;
                next[index + 1] = next[index]!;
                next[index] = tmp;
                void run(() =>
                  reorder.mutateAsync({
                    planId: shell.id,
                    blocks: next.map((x, i) => ({ id: x.id, order: i + 1 })),
                  }),
                );
              },
            },
          ]
        : []),
      ...(b.durationWeeks < BLOCK_WEEKS.max
        ? [
            {
              label: t('+1 week'),
              onPress: () =>
                void run(() =>
                  patch.mutateAsync({
                    planId: shell.id,
                    blockId: b.id,
                    input: { durationWeeks: b.durationWeeks + 1 },
                  }),
                ),
            },
          ]
        : []),
      ...(b.durationWeeks > 1
        ? [
            {
              label: t('−1 week'),
              onPress: () =>
                void run(() =>
                  patch.mutateAsync({
                    planId: shell.id,
                    blockId: b.id,
                    input: { durationWeeks: Math.max(1, b.durationWeeks - 1) },
                  }),
                ),
            },
          ]
        : []),
      ...(blocks.length > 1
        ? [
            {
              label: t('Delete'),
              style: 'destructive' as const,
              onPress: () => {
                Alert.alert(t('Delete block?'), b.name, [
                  { text: t('Cancel'), style: 'cancel' },
                  {
                    text: t('Delete'),
                    style: 'destructive',
                    onPress: () =>
                      void run(() => remove.mutateAsync({ planId: shell.id, blockId: b.id })),
                  },
                ]);
              },
            },
          ]
        : []),
      { label: t('Cancel'), style: 'cancel' as const },
    ];

    showActionSheet({ title: b.name, options });
  };

  return (
    <>
      <Stack.Screen options={{ title: t('Edit blocks'), headerShown: true }} />
      {plan.isLoading && !shell ? (
        <ListSkeleton rows={4} />
      ) : (
        <ScrollView
          className="flex-1 bg-surface"
          contentContainerClassName="content-column px-6 pb-12 pt-4"
        >
          {!shell ? (
            <View className="gap-3">
              <Text className="text-base text-text-muted">{t('No active plan.')}</Text>
              <Button
                label={t('Create plan')}
                onPress={() => router.push(APP_HREFS.planCreate as Href)}
              />
            </View>
          ) : (
            <>
              {error ? (
                <View className="mb-3 rounded-xl border border-danger/40 bg-tint-error p-3">
                  <Text accessibilityLiveRegion="polite" className="text-sm text-danger">
                    {error}
                  </Text>
                </View>
              ) : null}

              <Text className="mb-2 text-sm text-text-muted">
                {t('Tap a phase to reorder or edit.')}
              </Text>
              <View>
                {blocks.map((b, index) => (
                  <AnimatedPressable
                    key={b.id}
                    hitSlop={8}
                    disabled={busy}
                    onPress={() => openBlockActions(index)}
                    accessibilityRole="button"
                    accessibilityLabel={`${tTerm(b.name)}, ${humanizeBlockType(b.type)}`}
                    accessibilityValue={{
                      text: [
                        tn(b.durationWeeks, '{count} week', '{count} weeks'),
                        humanizeFocus(b.primaryFocus),
                      ]
                        .filter(Boolean)
                        .join(', '),
                    }}
                    className="border-b border-border/80 py-3"
                  >
                    <Text className="text-base font-medium text-text-primary">{tTerm(b.name)}</Text>
                    <Text className="mt-1 text-sm text-text-muted">
                      {[
                        humanizeBlockType(b.type),
                        tn(b.durationWeeks, '{count} week', '{count} weeks'),
                        humanizeFocus(b.primaryFocus),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </Text>
                  </AnimatedPressable>
                ))}
              </View>

              <Text className="mb-2 mt-6 text-sm font-medium text-text-muted">
                {t('Add block')}
              </Text>
              <TextInput
                accessibilityLabel={t('Name')}
                className="mb-2 rounded-xl border border-border-control bg-card px-3 py-2.5 text-text-primary"
                placeholder={t('Name')}
                placeholderTextColor={theme.textMuted}
                value={name}
                onChangeText={setName}
              />
              <View className="mb-2 flex-row flex-wrap gap-2">
                {BLOCK_TYPES.map((t) => (
                  <AnimatedPressable
                    accessibilityRole="radio"
                    accessibilityState={{ checked: type === t.id }}
                    key={t.id}
                    onPress={() => {
                      hapticLight();
                      setType(t.id);
                    }}
                    hitSlop={8}
                    className={`rounded-xl border px-3 py-1.5 ${
                      type === t.id ? 'border-brand bg-brand/15' : 'border-border'
                    }`}
                  >
                    <Text
                      className={`text-xs font-semibold ${
                        type === t.id ? 'text-brand' : 'text-text-primary'
                      }`}
                    >
                      {t.label}
                    </Text>
                  </AnimatedPressable>
                ))}
              </View>
              <TextInput
                accessibilityLabel={t('Duration weeks')}
                className="mb-3 rounded-xl border border-border-control bg-card px-3 py-2.5 text-text-primary"
                placeholder={t('Duration weeks')}
                placeholderTextColor={theme.textMuted}
                keyboardType="number-pad"
                value={weeks}
                onChangeText={setWeeks}
              />
              <Text
                accessibilityLiveRegion="polite"
                className={`-mt-1.5 mb-3 text-xs ${durationWeeks == null ? 'text-danger' : 'text-text-muted'}`}
                testID="plan-block-weeks-range"
              >
                {t('Enter a whole number from {min} to {max}.', BLOCK_WEEKS)}
              </Text>
              <Button
                label={t('Add block')}
                loading={busy}
                disabled={busy || !name.trim() || durationWeeks == null}
                onPress={() => {
                  if (durationWeeks == null) return;
                  void run(async () => {
                    await create.mutateAsync({
                      planId: shell.id,
                      input: {
                        name: name.trim(),
                        type,
                        primaryFocus: defaultFocusOf(type),
                        durationWeeks,
                      },
                    });
                    setName('');
                  });
                }}
              />
            </>
          )}
        </ScrollView>
      )}

      <BottomSheet
        visible={Boolean(renameTarget)}
        onClose={() => setRenameTarget(null)}
        keyboard
        testID="plan-block-rename-sheet"
      >
        <Text accessibilityRole="header" className="mb-3 text-lg font-semibold text-text-primary">
          {t('Rename block')}
        </Text>
        <TextInput
          accessibilityLabel={t('Name')}
          className="mb-4 rounded-xl border border-border-control bg-card px-3 py-2.5 text-text-primary"
          value={renameValue}
          onChangeText={setRenameValue}
          placeholder={t('Name')}
          placeholderTextColor={theme.textMuted}
          autoFocus
        />
        <Button
          label={t('Save')}
          loading={busy}
          disabled={busy || !renameValue.trim() || !shell || !renameTarget}
          onPress={() => {
            if (!shell || !renameTarget) return;
            const nextName = renameValue.trim();
            void run(async () => {
              await patch.mutateAsync({
                planId: shell.id,
                blockId: renameTarget.id,
                input: { name: nextName },
              });
              setRenameTarget(null);
            });
          }}
        />
        <View className="mt-3">
          <Button label={t('Cancel')} variant="secondary" onPress={() => setRenameTarget(null)} />
        </View>
      </BottomSheet>
    </>
  );
}
