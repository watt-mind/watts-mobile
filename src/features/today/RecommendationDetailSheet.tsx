/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md · designed-as-app */
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/src/components/Button';
import { fuelStateLabel } from '@/src/features/nutrition/mapNutrition';
import { useTodayNutritionQuery } from '@/src/features/nutrition/useNutrition';
import { isNutritionTrackingEnabled } from '@/src/features/profile/mapProfile';
import { useAthleteToday } from '@/src/features/profile/useAthleteToday';
import { useAthleteProfileQuery } from '@/src/features/profile/useProfile';
import { recoveryItemTitle } from '@/src/features/recovery/mapRecovery';
import type { RecoveryContextItem } from '@/src/features/recovery/types';
import {
  formatDriverRowText,
  mapRecommendationDrivers,
} from '@/src/features/today/mapRecommendationDrivers';
import { heroToneForAction, type HeroTone } from '@/src/features/today/mapTodayPayload';
import type { RecommendationDetailViewModel } from '@/src/features/today/types';
import { PAGE_SHEET_EDGES } from '@/src/lib/pageSheetEdges';
import { t } from '@/src/i18n';

const BADGE_CLASSES: Record<HeroTone, string> = {
  train: 'bg-brand/15 border-brand/40',
  rest: 'bg-recovery/20 border-recovery/40',
  modify: 'bg-modify/20 border-modify/40',
};

const BADGE_TEXT: Record<HeroTone, string> = {
  train: 'text-brand',
  rest: 'text-recovery',
  modify: 'text-modify',
};

function sourceBadgeClass(sourceType: RecoveryContextItem['sourceType']): string {
  switch (sourceType) {
    case 'imported':
      return 'bg-recovery/10 border-recovery/40 text-recovery';
    case 'manual_event':
      return 'bg-modify/10 border-modify/40 text-modify';
    default:
      return 'bg-success/10 border-success/25 text-success';
  }
}

function PlanCard({
  title,
  durationMin,
  tss,
  description,
  tintClass = 'bg-card border-border',
}: {
  title: string;
  durationMin: number | null;
  tss: number | null;
  description?: string | null;
  tintClass?: string;
}) {
  const meta = [
    durationMin != null ? t('{durationMin} min', { durationMin }) : null,
    tss != null ? t('{tss} TSS', { tss: Math.round(tss) }) : null,
  ]
    .filter(Boolean)
    .join(' • ');

  return (
    <View className={`rounded-xl border p-3 ${tintClass}`}>
      <Text className="font-semibold text-text-primary">{title}</Text>
      {meta ? <Text className="mt-1 text-sm text-text-muted">{meta}</Text> : null}
      {description ? (
        <Text className="mt-2 text-sm leading-5 text-text-body">{description}</Text>
      ) : null}
    </View>
  );
}

export function RecommendationDetailSheet({
  visible,
  detail,
  recoveryItems,
  accepting = false,
  onClose,
  onAccept,
}: {
  visible: boolean;
  detail: RecommendationDetailViewModel | null;
  recoveryItems?: RecoveryContextItem[];
  accepting?: boolean;
  onClose: () => void;
  onAccept: () => void;
}) {
  const tone = heroToneForAction(detail?.action);
  const recovery = recoveryItems ?? [];

  const profileQuery = useAthleteProfileQuery();
  const trackingEnabled = isNutritionTrackingEnabled(profileQuery.data);
  const nutritionQuery = useTodayNutritionQuery(useAthleteToday(), {
    enabled: visible && trackingEnabled,
  });
  const fuelLabel =
    trackingEnabled && nutritionQuery.data?.fuelState != null
      ? fuelStateLabel(nutritionQuery.data.fuelState)
      : null;

  const drivers = detail
    ? mapRecommendationDrivers({
        recoveryAnalysis: detail.recoveryAnalysis,
        keyFactors: detail.keyFactors,
        fuelStateLabel: fuelLabel,
      })
    : [];
  // Show when there are rows, or when Why? exists so thin-data mornings stay honest.
  const showDriversSection = Boolean(detail) && (drivers.length > 0 || Boolean(detail?.reasoning));

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <SafeAreaView className="flex-1 bg-surface" edges={PAGE_SHEET_EDGES}>
        <View className="flex-row items-start justify-between border-b border-border px-5 py-4">
          <View className="min-w-0 flex-1 pr-3">
            <Text accessibilityRole="header" className="text-xl font-semibold text-text-primary">
              {t('Today’s Training Recommendation')}
            </Text>
            <Text className="mt-1 text-sm leading-5 text-text-muted">
              {t(
                'In-depth breakdown of your daily training recommendation. Suggested changes are only applied if you explicitly accept them.',
              )}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={onClose}
            className="active:opacity-70"
            hitSlop={8}
          >
            <Text className="text-sm font-semibold text-brand">{t('Close')}</Text>
          </Pressable>
        </View>

        <ScrollView className="flex-1" contentContainerClassName="content-column px-5 pb-10 pt-5">
          {!detail ? (
            <Text className="text-sm text-text-muted">
              {t('No recommendation details available.')}
            </Text>
          ) : (
            <View className="gap-5">
              <View className="items-center">
                <View
                  className={`rounded-2xl border px-4 py-2 ${BADGE_CLASSES[tone]}`}
                  accessibilityRole="text"
                >
                  <Text className={`text-lg font-semibold ${BADGE_TEXT[tone]}`}>
                    {detail.actionLabel}
                  </Text>
                </View>
                {detail.confidencePercent != null ? (
                  <Text className="mt-2 text-sm text-text-muted">
                    {t('Confidence: {confidencePercent}%', {
                      confidencePercent: detail.confidencePercent,
                    })}
                  </Text>
                ) : null}
              </View>

              {detail.reasoning ? (
                <View>
                  <Text className="mb-2 text-base font-semibold text-text-primary">
                    {t('Why?')}
                  </Text>
                  <Text className="text-sm leading-5 text-text-body">{detail.reasoning}</Text>
                </View>
              ) : null}

              {recovery.length > 0 ? (
                <View>
                  <Text className="mb-2 text-base font-semibold text-text-primary">
                    {t('Recovery Context')}
                  </Text>
                  <View className="gap-2">
                    {recovery.map((item) => (
                      <View
                        key={item.id}
                        className="rounded-xl border border-border bg-card px-3 py-3"
                      >
                        <View className="flex-row flex-wrap items-center gap-2">
                          <Text className="text-sm font-medium text-text-primary">
                            {recoveryItemTitle(item)}
                          </Text>
                          <View
                            className={`rounded-full border px-2 py-0.5 ${sourceBadgeClass(item.sourceType)}`}
                          >
                            <Text className="text-xs">{item.origin}</Text>
                          </View>
                        </View>
                        <Text className="mt-1 text-sm text-text-muted">
                          {item.description || t('Logged in today’s recovery.')}
                        </Text>
                      </View>
                    ))}
                  </View>
                </View>
              ) : null}

              {showDriversSection ? (
                <View>
                  <Text className="mb-1 text-base font-semibold text-text-primary">
                    {t('What drove this')}
                  </Text>
                  <Text className="mb-2 text-xs leading-4 text-text-muted">
                    {t(
                      'Inputs Coach Watts used for this recommendation — not live device readings.',
                    )}
                  </Text>
                  {drivers.length > 0 ? (
                    <View className="gap-1.5">
                      {drivers.map((row) => (
                        <View key={row.id} className="flex-row gap-2">
                          <Text className="text-sm text-text-muted">›</Text>
                          <Text className="flex-1 text-sm leading-5 text-text-body">
                            {formatDriverRowText(row)}
                          </Text>
                        </View>
                      ))}
                    </View>
                  ) : (
                    <Text className="text-sm leading-5 text-text-muted">
                      {t('Limited inputs for this recommendation.')}
                    </Text>
                  )}
                </View>
              ) : null}

              {detail.originalPlan ? (
                <View>
                  <Text className="mb-2 text-base font-semibold text-text-primary">
                    {t('Original Plan')}
                  </Text>
                  <PlanCard
                    title={detail.originalPlan.title}
                    durationMin={detail.originalPlan.durationMin}
                    tss={detail.originalPlan.tss}
                  />
                </View>
              ) : null}

              {detail.suggestedChanges ? (
                <View>
                  <Text className="mb-2 text-base font-semibold text-text-primary">
                    {t('Suggested Changes')}
                  </Text>
                  <PlanCard
                    title={detail.suggestedChanges.title || t('Suggested change')}
                    durationMin={detail.suggestedChanges.durationMin}
                    tss={detail.suggestedChanges.tss}
                    description={detail.suggestedChanges.description}
                    tintClass="border-recovery/40 bg-recovery/10"
                  />
                </View>
              ) : null}
            </View>
          )}
        </ScrollView>

        <View className="border-t border-border">
          <View className="content-column gap-3 px-5 py-4">
            {detail?.canAccept ? (
              <Button label={t('Accept Changes')} onPress={onAccept} loading={accepting} />
            ) : null}
            <Button variant="secondary" label={t('Close')} onPress={onClose} />
          </View>
        </View>
      </SafeAreaView>
    </Modal>
  );
}
