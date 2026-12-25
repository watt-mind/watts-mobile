/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md · designed-as-app */
import { useRouter, type Href } from 'expo-router';
import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/src/auth/AuthContext';
import { trackActivationEvent } from '@/src/features/activation/analytics';
import { activationIdentity } from '@/src/features/activation/connectLater';
import { skipPlanForNow } from '@/src/features/activation/skipPlan';
import {
  useActivationStatus,
  useAdvanceActivationStatus,
} from '@/src/features/activation/useActivationStatus';
import { usePrimaryGoalQuery } from '@/src/features/goals/useGoals';
import { PlanGeneratorPanel } from '@/src/features/plans/PlanGeneratorPanel';
import { useKeyboardOverlap } from '@/src/hooks/useKeyboardOverlap';
import { consumeReturnHref } from '@/src/linking/pendingReturnPath';
import { t } from '@/src/i18n';

export default function ActivationPlanScreen() {
  const router = useRouter();
  const { instanceUrl, user } = useAuth();
  const identity = activationIdentity(instanceUrl, user);
  const { data: activation } = useActivationStatus();
  const primaryGoal = usePrimaryGoalQuery();
  const advance = useAdvanceActivationStatus();
  const preferredGoalId = activation?.primaryGoalId ?? primaryGoal.data?.id ?? null;
  const { containerRef, overlap } = useKeyboardOverlap();

  return (
    <SafeAreaView className="flex-1 bg-surface" edges={['bottom']}>
      <View ref={containerRef} className="flex-1">
        <ScrollView
          contentContainerClassName="content-column px-6 pt-2"
          contentContainerStyle={{ paddingBottom: 40 + overlap }}
          keyboardShouldPersistTaps="handled"
        >
          <Text accessibilityRole="header" className="text-2xl font-semibold text-text-primary">
            {t('Build a starter plan')}
          </Text>
          <Text className="mb-6 mt-2 text-base text-text-muted">
            {t(
              'Build a plan you can activate. We’ll preview the first week — keep refining anytime on the Plan tab.',
            )}
          </Text>
          <PlanGeneratorPanel
            preferredGoalId={preferredGoalId}
            onCreateGoal={() => router.push('/(activation)/goal?another=1')}
            onContinueWithoutPlan={
              identity
                ? () => {
                    skipPlanForNow(identity);
                    void consumeReturnHref().then((href) => router.replace(href as Href));
                  }
                : undefined
            }
            onActivated={async (planId) => {
              trackActivationEvent('activation_plan_activated');
              await advance({ mobileActivationStep: 'insight', activePlanId: planId });
              router.replace('/(activation)/insight');
            }}
          />
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}
