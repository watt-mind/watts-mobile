/**
 * Row subtitle mappers for the More / Settings menus.
 *
 * Menu rows carry a status line so the list reads as live state rather than a
 * table of contents ("Pro · renews 12 Aug", "3 friends joined"). Pure functions
 * so the copy is unit-testable without mounting a screen.
 */
import type { SubscriptionSummary, SubscriptionTier } from '@/src/features/subscriptions/types';
import { currentLocale, dateLocale, t, tn } from '@/src/i18n';

/** Compact "12 Aug" used inside one-line row subtitles. */
export function shortDateLabel(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const tag = currentLocale() === 'en' ? 'en-GB' : dateLocale();
  return date.toLocaleDateString(tag, { day: 'numeric', month: 'short' });
}

export function subscriptionTierLabel(tier: SubscriptionTier): string {
  switch (tier) {
    case 'PRO':
      return 'Pro';
    case 'SUPPORTER':
      return 'Supporter';
    default:
      return t('Free');
  }
}

const URGENT_STATUSES = ['PAST_DUE', 'BILLING_RETRY', 'GRACE_PERIOD'] as const;

/**
 * More / Settings → Subscription subtitle. Surfaces the tier plus the single
 * most useful fact: an action-required warning, the renewal date, or the end date.
 */
export function subscriptionRowDetail(
  summary: SubscriptionSummary | undefined,
  opts: { isLoading?: boolean; isError?: boolean; canPurchase?: boolean } = {},
): string {
  if (!summary) {
    if (opts.isError) return t('Status unavailable');
    if (opts.isLoading) return t('Checking…');
    return opts.canPurchase ? t('Plan, billing & restore purchases') : t('Your current plan');
  }

  const tier = subscriptionTierLabel(summary.tier);

  if (summary.hasCollision) return t('{tier} · multiple active subscriptions', { tier });
  if (summary.tier === 'FREE') {
    return opts.canPurchase ? t('Free plan · see what Supporter unlocks') : t('Free plan');
  }

  // The entitlement the athlete is actually paying for drives the date line.
  const active =
    summary.subscriptions.find((s) => s.tier === summary.tier && s.status === 'ACTIVE') ??
    summary.subscriptions.find((s) => s.tier === summary.tier) ??
    summary.subscriptions[0];

  if (!active) return tier;

  if (URGENT_STATUSES.includes(active.status as (typeof URGENT_STATUSES)[number])) {
    return t('{tier} · action required', { tier });
  }

  const end = shortDateLabel(active.entitlementEnd);
  if (!end) return tier;
  if (active.autoRenew === true) return t('{tier} · renews {end}', { tier, end });
  if (active.autoRenew === false) return t('{tier} · ends {end}', { tier, end });
  return t('{tier} · through {end}', { tier, end });
}

/**
 * More → Invite a friend subtitle. Attribution count is social proof once it
 * exists; before that the copy promises the outcome, not the mechanism.
 */
export function inviteRowDetail(attributedCount: number | undefined): string {
  if (!attributedCount || attributedCount < 1) {
    return t('Share your code — they’ll be set up in minutes');
  }
  return tn(attributedCount, '{count} friend joined so far', '{count} friends joined so far');
}

export function notificationsRowDetail(
  unreadCount: number | undefined,
  opts: { isLoading?: boolean } = {},
): string {
  if (unreadCount === undefined) return opts.isLoading ? t('Checking…') : t('Status unavailable');
  if (unreadCount <= 0) return t('All caught up');
  return tn(unreadCount, '{count} unread', '{count} unread');
}
