import { formatClockTime } from '@/src/features/events/mapEvents';
import { router, type Href } from 'expo-router';
import { Alert, Pressable, Text, View } from 'react-native';

import { friendlyError, httpStatus } from '@/src/api/errors';
import { Button } from '@/src/components/Button';
import { formatActivityDate, formatDuration } from '@/src/features/activity/mapActivity';
import { t } from '@/src/i18n';
import { hapticError, hapticSuccess } from '@/src/lib/haptics';
import { APP_HREFS } from '@/src/linking/appHrefs';

import type { PlanProposal, PlanProposalAnswer, PlanProposalChange } from './planProposal';
import { useAnswerPlanProposal, usePlanProposalQuery } from './usePlanProposal';

const TEXTS: Record<PlanProposal['kind'], { title: string; reason: string }> = {
  MISSED: {
    title: t('Move a missed session?'),
    reason: t(
      'You missed an important session, and there is room for it this week without adding load.',
    ),
  },
  UNWELL: {
    title: t('Take it easy while you recover?'),
    reason: t(
      'You logged an illness or injury. This gives you a few days off and an easier return.',
    ),
  },
  LOW_WEEK: {
    title: t('Ease back into your plan?'),
    reason: t(
      'You trained much less than planned last week. Shorter sessions keep the next 7 days from being a big jump.',
    ),
  },
};

function describe(change: PlanProposalChange): string {
  const date = formatActivityDate(change.date);
  if (change.action === 'MOVE') {
    const time = (value?: string | null) =>
      value === undefined ? '' : value ? ' ' + formatClockTime(value) : ' —';
    return (
      date + time(change.fromTime) + ' → ' + formatActivityDate(change.to) + time(change.startTime)
    );
  }
  if (change.action === 'SKIP') return t('{date}: skip', { date });
  return t('{date}: {from} → {to}', {
    date,
    from: formatDuration(change.fromSec),
    to: formatDuration(change.toSec),
  });
}

/** A change of the plan that the server suggests, or the accepted one while it can be undone. */
export function PlanProposalCard() {
  const { data: proposal } = usePlanProposalQuery();
  const { mutate, isPending, variables } = useAnswerPlanProposal();
  if (!proposal) return null;

  const accepted = proposal.status === 'ACCEPTED';
  const { title, reason } = TEXTS[proposal.kind];
  const sending = isPending ? variables.answer : null;

  const send = (answer: PlanProposalAnswer) =>
    mutate(
      { id: proposal.id, answer },
      {
        onSuccess: () => {
          if (answer !== 'dismiss') hapticSuccess();
        },
        onError: (error) => {
          hapticError();
          // Not on the card, which goes away when the suggestion no longer fits.
          if (httpStatus(error) === 409) {
            Alert.alert(
              t('Your plan could not be changed'),
              t('Your plan has changed in the meantime, so this suggestion no longer fits.'),
            );
            return;
          }
          Alert.alert(
            t('We couldn’t confirm your answer'),
            friendlyError(error, t('Something went wrong. Try again, or continue in Coach Watts.')),
          );
        },
      },
    );

  return (
    <View
      testID="plan-proposal"
      accessibilityLiveRegion="polite"
      className="mt-6 rounded-2xl border border-border bg-card p-5"
    >
      <Text accessibilityRole="header" className="text-lg font-semibold text-text-primary">
        {accepted ? t('Your plan has been changed') : title}
      </Text>
      {accepted ? null : <Text className="mt-1 text-sm leading-5 text-text-muted">{reason}</Text>}
      <View className="mt-2">
        {proposal.changes.map((change) => (
          <Pressable
            key={change.workoutId}
            accessibilityRole="button"
            className="border-b border-border/80 py-3 active:opacity-80"
            onPress={() => router.push(APP_HREFS.plannedDetail(change.workoutId) as Href)}
          >
            <Text className="text-base font-medium text-text-primary">{change.title}</Text>
            <Text className="mt-1 text-sm text-text-muted">{describe(change)}</Text>
          </Pressable>
        ))}
      </View>
      <View className="mt-5 gap-3">
        {accepted ? (
          <Button
            testID="plan-proposal-undo"
            label={t('Undo')}
            variant="secondary"
            loading={isPending}
            onPress={() => send('undo')}
          />
        ) : (
          <>
            <Button
              testID="plan-proposal-accept"
              label={t('Change my plan')}
              loading={sending === 'accept'}
              disabled={isPending}
              onPress={() => send('accept')}
            />
            <Button
              testID="plan-proposal-dismiss"
              label={t('Keep it as it is')}
              variant="secondary"
              loading={sending === 'dismiss'}
              disabled={isPending}
              onPress={() => send('dismiss')}
            />
          </>
        )}
      </View>
    </View>
  );
}
