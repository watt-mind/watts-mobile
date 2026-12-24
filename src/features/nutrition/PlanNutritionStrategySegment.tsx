/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md · designed-as-app
 * pre-emit critique: P5 H5 E4 S4 R5 V4 — one standing hero → feed → horizon
 */
import { useAnnounce } from '@/src/hooks/useAnnounce';
import { useState } from 'react';
import { Alert, Text, View } from 'react-native';

import { friendlyError } from '@/src/api/errors';
import { useAuth } from '@/src/auth/AuthContext';
import { AnimatedPressable } from '@/src/components/AnimatedPressable';
import { Button } from '@/src/components/Button';
import { Skeleton } from '@/src/components/Skeleton';
import { openInstanceWeb } from '@/src/features/account/openInstanceWeb';
import { hapticError, hapticLight, hapticSuccess } from '@/src/lib/haptics';

import { EnergyHorizonChart } from './EnergyHorizonChart';
import { FuelStateExplainSheet } from './FuelStateExplainSheet';
import {
  formatHydrationDebtLiters,
  hydrationStatusLabel,
  isHorizonLegible,
  type HydrationRingStatus,
} from './mapNutritionStrategy';
import {
  useNutritionActiveFeedQuery,
  useNutritionExtendedWaveQuery,
  useNutritionStrategyQuery,
  useResetNutritionHydrationMutation,
} from './useNutrition';
import { t } from '@/src/i18n';

type Props = {
  /** Only fetch while this Strategy segment is focused. */
  enabled: boolean;
};

function BlockError({
  message,
  onRetry,
  testID,
}: {
  message: string;
  onRetry: () => void;
  testID: string;
}) {
  return (
    <View testID={testID} className="rounded-xl border border-danger/40 bg-tint-error px-3 py-2.5">
      <Text className="text-sm text-danger">{message}</Text>
      <AnimatedPressable
        accessibilityRole="button"
        hitSlop={8}
        className="mt-2 self-start"
        onPress={onRetry}
      >
        <Text className="text-sm font-semibold text-brand">{t('Retry')}</Text>
      </AnimatedPressable>
    </View>
  );
}

function hydrationStatusClass(status: HydrationRingStatus): string {
  if (status === 'red') return 'text-danger';
  if (status === 'yellow') return 'text-modify';
  return 'text-hydration';
}

export function PlanNutritionStrategySegment({ enabled }: Props) {
  const { instanceUrl } = useAuth();
  const strategyQuery = useNutritionStrategyQuery({ enabled });
  const waveQuery = useNutritionExtendedWaveQuery({ enabled });
  const feedQuery = useNutritionActiveFeedQuery({ enabled });
  const resetHydration = useResetNutritionHydrationMutation();
  const [explainOpen, setExplainOpen] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  useAnnounce(resetError);

  const standing = strategyQuery.data;
  const feed = feedQuery.data;
  const wavePoints = waveQuery.data ?? [];
  const horizonOk = isHorizonLegible(wavePoints);

  const confirmReset = () => {
    Alert.alert(
      t('Reset hydration debt?'),
      standing?.hydrationFlushPrompt ?? t('This sets today’s starting fluid deficit to zero.'),
      [
        { text: t('Cancel'), style: 'cancel' },
        {
          text: t('Reset'),
          style: 'destructive',
          onPress: () => {
            setResetError(null);
            resetHydration.mutate(undefined, {
              onSuccess: () => hapticSuccess(),
              onError: (err) => {
                hapticError();
                setResetError(friendlyError(err, t('Could not reset hydration')));
              },
            });
          },
        },
      ],
    );
  };

  return (
    <View testID="plan-nutrition-strategy" className="gap-6">
      {/* Hero standing — fuel first, hydration as secondary measure */}
      <View testID="nutrition-strategy-fuel-state">
        {strategyQuery.isLoading && !standing ? (
          <View className="gap-2">
            <Skeleton className="h-8 w-1/2" />
            <Skeleton className="h-16 rounded-xl" />
          </View>
        ) : strategyQuery.isError ? (
          <BlockError
            testID="nutrition-strategy-fuel-error"
            message={friendlyError(strategyQuery.error, t('Could not load fuel state'))}
            onRetry={() => void strategyQuery.refetch()}
          />
        ) : standing?.todayFuelLabel ? (
          <>
            <AnimatedPressable
              accessibilityRole="button"
              accessibilityLabel={t('Fuel state {todayFuelLabel}. Explain.', {
                todayFuelLabel: standing.todayFuelLabel,
              })}
              accessibilityValue={
                standing.todayCarbsTarget != null
                  ? {
                      text: t('Carb target · {todayCarbsTarget}g', {
                        todayCarbsTarget: Math.round(standing.todayCarbsTarget),
                      }),
                    }
                  : undefined
              }
              hitSlop={8}
              onPress={() => {
                hapticLight();
                setExplainOpen(true);
              }}
            >
              <Text className="text-2xl font-semibold text-text-primary">
                {standing.todayFuelLabel}
              </Text>
              {standing.todayCarbsTarget != null ? (
                <Text className="mt-1 text-sm text-text-muted">
                  {t('Carb target · {todayCarbsTarget}g', {
                    todayCarbsTarget: Math.round(standing.todayCarbsTarget),
                  })}
                </Text>
              ) : null}
              <Text className="mt-2 text-sm font-semibold text-brand">{t('Why this state')}</Text>
            </AnimatedPressable>
            {standing.summary ? (
              <Text className="mt-3 text-sm leading-5 text-text-body">{standing.summary}</Text>
            ) : null}
          </>
        ) : (
          <Text className="text-sm text-text-muted">{t('No fuel state for today yet.')}</Text>
        )}

        {standing && !strategyQuery.isError ? (
          <View testID="nutrition-strategy-hydration" className="mt-5">
            <View className="flex-row items-end gap-3">
              <Text className="text-3xl font-semibold text-text-primary">
                {formatHydrationDebtLiters(standing.hydrationDebtMl)}
              </Text>
              <Text
                className={`mb-1 text-sm font-semibold ${hydrationStatusClass(
                  standing.hydrationStatus,
                )}`}
              >
                {hydrationStatusLabel(standing.hydrationStatus)}
              </Text>
            </View>
            <Text className="mt-1 text-sm text-text-muted">{t('Fluid debt into today')}</Text>
            {standing.hydrationAdvice ? (
              <Text className="mt-2 text-sm leading-5 text-text-body">
                {standing.hydrationAdvice}
              </Text>
            ) : null}
            {standing.showHydrationFlushPrompt ? (
              <View className="mt-3 gap-2">
                {standing.hydrationFlushPrompt ? (
                  <Text className="text-sm text-text-body">{standing.hydrationFlushPrompt}</Text>
                ) : null}
                <Button
                  label={t('Reset hydration debt')}
                  variant="secondary"
                  testID="nutrition-hydration-reset"
                  loading={resetHydration.isPending}
                  disabled={resetHydration.isPending}
                  onPress={confirmReset}
                />
              </View>
            ) : null}
            {resetError ? (
              <Text accessibilityLiveRegion="polite" className="mt-2 text-sm text-danger">
                {resetError}
              </Text>
            ) : null}
          </View>
        ) : null}
      </View>

      {/* Active feed */}
      <View testID="nutrition-strategy-active-feed" className="gap-2">
        <Text
          accessibilityRole="header"
          className="text-xs font-semibold uppercase tracking-widest text-text-muted"
        >
          {t('Fueling now')}
        </Text>
        {feedQuery.isLoading && !feed ? (
          <Skeleton className="h-16 rounded-xl" />
        ) : feedQuery.isError ? (
          <BlockError
            testID="nutrition-strategy-feed-error"
            message={friendlyError(feedQuery.error, t('Could not load fueling feed'))}
            onRetry={() => void feedQuery.refetch()}
          />
        ) : feed?.empty ? (
          <Text className="text-sm text-text-muted" testID="nutrition-strategy-feed-empty">
            {t(
              'Nothing specific to fuel with right now. Check Today for your next fueling window.',
            )}
          </Text>
        ) : (
          <View className="gap-3">
            {feed?.entries.map((entry, index) => (
              <View
                key={`${entry.kind}-${entry.title}-${index}`}
                className="border-b border-border/80 pb-3"
              >
                <Text className="text-base font-medium text-text-primary">{entry.title}</Text>
                {entry.detail ? (
                  <Text className="mt-1 text-sm text-text-muted">{entry.detail}</Text>
                ) : null}
              </View>
            ))}
          </View>
        )}
      </View>

      {/* Energy horizon */}
      <View className="gap-2">
        <Text className="text-sm font-semibold text-text-primary">{t('Energy horizon')}</Text>
        {waveQuery.isLoading && wavePoints.length === 0 ? (
          <Skeleton className="h-24 rounded-xl" />
        ) : waveQuery.isError ? (
          <BlockError
            testID="nutrition-strategy-horizon-error"
            message={friendlyError(waveQuery.error, t('Could not load energy horizon'))}
            onRetry={() => void waveQuery.refetch()}
          />
        ) : horizonOk ? (
          <EnergyHorizonChart points={wavePoints} />
        ) : (
          <View testID="nutrition-strategy-horizon-web" className="gap-2">
            <Text className="text-sm text-text-muted">
              {t(
                'This horizon isn’t readable on a phone yet. Open Coach Watts for the full chart.',
              )}
            </Text>
            <AnimatedPressable
              hitSlop={8}
              onPress={() => void openInstanceWeb(instanceUrl, '/nutrition')}
              accessibilityRole="button"
              accessibilityLabel={t('Open nutrition strategy on web')}
            >
              <Text className="text-sm font-semibold text-brand">{t('Open in Coach Watts')}</Text>
            </AnimatedPressable>
          </View>
        )}
      </View>

      {standing ? (
        <FuelStateExplainSheet
          visible={explainOpen}
          state={standing.todayFuelState}
          isRest={standing.todayIsRest}
          carbsTarget={standing.todayCarbsTarget}
          onClose={() => setExplainOpen(false)}
        />
      ) : null}
    </View>
  );
}
