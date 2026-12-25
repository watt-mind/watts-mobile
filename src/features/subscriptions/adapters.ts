import type {
  PlanChangeKind,
  ProviderSubscriptionStatus,
  StoreIntroOffer,
  StorePackage,
  SubscriptionSummary,
  SubscriptionTier,
} from './types';
import { dateLocale, t, tn } from '@/src/i18n';

export function classifyProductTier(
  productId: string,
  supporterProductIds: readonly string[],
  proProductIds: readonly string[],
): Exclude<SubscriptionTier, 'FREE'> | null {
  if (proProductIds.includes(productId)) return 'PRO';
  if (supporterProductIds.includes(productId)) return 'SUPPORTER';
  return null;
}

export function packagePeriod(
  identifier: string,
  packageType: string,
): 'MONTHLY' | 'ANNUAL' | null {
  const normalized = `${identifier}:${packageType}`.toLowerCase();
  if (normalized.includes('annual')) return 'ANNUAL';
  if (normalized.includes('month')) return 'MONTHLY';
  return null;
}

/** Client CustomerInfo is diagnostic only; paid feature state always follows this server summary. */
export function canonicalSubscriptionTier(summary: SubscriptionSummary): SubscriptionTier {
  return summary.tier;
}

export function identityForSession(input: {
  authenticated: boolean;
  hostedAcquisitionEnabled: boolean;
  userId?: string | null;
}): string | null {
  return input.authenticated && input.hostedAcquisitionEnabled ? (input.userId ?? null) : null;
}

export function formatProviderSubscriptionStatus(status: ProviderSubscriptionStatus): {
  label: string;
  isUrgent: boolean;
  colorClass: string;
} {
  switch (status) {
    case 'ACTIVE':
      return { label: t('Active'), isUrgent: false, colorClass: 'text-success' };
    case 'PAST_DUE':
      return {
        label: t('Past Due — Action Required'),
        isUrgent: true,
        colorClass: 'text-danger font-semibold',
      };
    case 'BILLING_RETRY':
      return {
        label: t('Billing Retry — Action Required'),
        isUrgent: true,
        colorClass: 'text-modify font-semibold',
      };
    case 'GRACE_PERIOD':
      return {
        label: t('Grace Period — Update Payment Method'),
        isUrgent: true,
        colorClass: 'text-modify font-semibold',
      };
    case 'CANCELED':
      return { label: t('Canceled'), isUrgent: false, colorClass: 'text-text-muted' };
    case 'EXPIRED':
      return { label: t('Expired'), isUrgent: false, colorClass: 'text-text-muted' };
    case 'PAUSED':
      return { label: t('Paused'), isUrgent: false, colorClass: 'text-text-muted' };
    default:
      return { label: status.replaceAll('_', ' '), isUrgent: false, colorClass: 'text-text-muted' };
  }
}

const TIER_RANK: Record<SubscriptionTier, number> = { FREE: 0, SUPPORTER: 1, PRO: 2 };

/** Statuses where the athlete still holds (or is being retried for) the product. */
const HOLDING_STATUSES: ReadonlySet<ProviderSubscriptionStatus> = new Set([
  'ACTIVE',
  'CANCELED',
  'GRACE_PERIOD',
  'BILLING_RETRY',
  'PAST_DUE',
  'PAUSED',
]);

/** Digits plus the separators stores use for grouping/decimals (incl. NBSP forms). */
const SEPARATORS = '.,\\u00A0\\u202F ';
const NUMERIC_TOKEN = new RegExp(`\\d[\\d${SEPARATORS}]*\\d|\\d`);
const SEPARATOR_TEST = new RegExp(`[${SEPARATORS}]`);

/**
 * Rewrite a store-formatted price with a different amount, preserving the
 * store's own symbol placement, separators and decimal count.
 * `"49,99 €"` + 4.1658 → `"4,17 €"`; `"¥5,800"` + 483 → `"¥483"`.
 * Returns null when the string carries no parsable amount.
 */
export function substitutePriceAmount(priceString: string, amount: number): string | null {
  const match = priceString.match(NUMERIC_TOKEN);
  if (!match) return null;
  const token = match[0];

  const [, decimalSeparator = '', decimalDigits = ''] = token.match(/([.,])(\d{1,2})$/) ?? [];
  const decimals = decimalDigits.length;
  const groupSeparator =
    [...token].reverse().find((ch) => SEPARATOR_TEST.test(ch) && ch !== decimalSeparator) ?? '';

  const fixed = amount.toFixed(decimals);
  const [whole = '0', fraction] = fixed.split('.');
  const grouped = groupSeparator
    ? whole.replace(/\B(?=(\d{3})+(?!\d))/g, groupSeparator)
    : (whole ?? '0');
  const rendered = fraction ? `${grouped}${decimalSeparator}${fraction}` : grouped;

  return priceString.replace(token, rendered);
}

/**
 * Real annual saving against the same tier's monthly package. Returns undefined
 * when there is nothing to compare against — never invent a discount claim.
 */
export function computeAnnualSavingsPercentage(
  annualAmount: number | undefined,
  monthlyAmount: number | undefined,
): number | undefined {
  if (!annualAmount || !monthlyAmount || annualAmount <= 0 || monthlyAmount <= 0) return undefined;
  const yearAtMonthlyRate = monthlyAmount * 12;
  const saving = Math.round(((yearAtMonthlyRate - annualAmount) / yearAtMonthlyRate) * 100);
  return saving >= 1 && saving < 100 ? saving : undefined;
}

/** Store-formatted per-month equivalent of an annual price. */
export function monthlyEquivalentPrice(
  annualPriceString: string,
  annualAmount: number | undefined,
): string | undefined {
  if (!annualAmount || annualAmount <= 0) return undefined;
  return substitutePriceAmount(annualPriceString, annualAmount / 12) ?? undefined;
}

/** "7 days", "1 month", "3 months" from the store's period unit + count. */
export function formatOfferPeriod(periodUnit: string, periodNumberOfUnits: number): string {
  const unit = periodUnit.toLowerCase().replace(/s$/, '');
  const count = periodNumberOfUnits > 0 ? periodNumberOfUnits : 1;
  switch (unit) {
    case 'day':
      return tn(count, '{count} day', '{count} days');
    case 'week':
      return tn(count, '{count} week', '{count} weeks');
    case 'month':
      return tn(count, '{count} month', '{count} months');
    case 'year':
      return tn(count, '{count} year', '{count} years');
    default:
      return `${count} ${unit}${count === 1 ? '' : 's'}`;
  }
}

/**
 * App Review requires the offer length *and* the converting price next to the
 * buy button — never just "includes a trial".
 */
export function formatIntroOfferDisclosure(
  offer: StoreIntroOffer,
  recurringPrice: string,
  period: 'MONTHLY' | 'ANNUAL',
): string {
  if (offer.type === 'FREE_TRIAL') {
    const params = { trial: offer.periodLabel, price: recurringPrice };
    return period === 'ANNUAL'
      ? t('{trial} free, then {price} per year. Cancel anytime before the trial ends.', params)
      : t('{trial} free, then {price} per month. Cancel anytime before the trial ends.', params);
  }
  const params = {
    introPrice: offer.priceString,
    period: offer.periodLabel,
    cycles: offer.cycles,
    price: recurringPrice,
  };
  if (offer.cycles > 1) {
    return period === 'ANNUAL'
      ? t(
          '{introPrice} for the first {period} for {cycles} periods, then {price} per year.',
          params,
        )
      : t(
          '{introPrice} for the first {period} for {cycles} periods, then {price} per month.',
          params,
        );
  }
  return period === 'ANNUAL'
    ? t('{introPrice} for the first {period}, then {price} per year.', params)
    : t('{introPrice} for the first {period}, then {price} per month.', params);
}

/** Lifecycle of the subscription-summary query, collapsed to the states callers need. */
export type SummaryQueryState = 'pending' | 'ready' | 'error';

/**
 * Buying before the server's subscription summary has arrived risks a double
 * web+store charge or a stacked Play subscription (the summary tells us what
 * the athlete already holds). `pending` covers both "never fetched" and
 * "refetching with no prior data" — there is nothing safe to decide on yet.
 * An errored query fails closed as `'error'`, not `'ready'`.
 */
export function summaryQueryState(summary: {
  isSuccess: boolean;
  isError: boolean;
}): SummaryQueryState {
  if (summary.isSuccess) return 'ready';
  if (summary.isError) return 'error';
  return 'pending';
}

/**
 * The plan chooser (and its purchase CTAs) may only render once the summary
 * has definitively settled — loading or errored summaries fail closed.
 */
export function canShowPlanChooser(input: {
  summaryState: SummaryQueryState;
  acquisitionEnabled: boolean;
  acquisitionSuppressed: boolean;
}): boolean {
  if (input.summaryState !== 'ready') return false;
  return input.acquisitionEnabled && !input.acquisitionSuppressed;
}

/** Store product ids the athlete currently holds through Apple or Google. */
export function activeStoreProductIds(summary: SubscriptionSummary | undefined): string[] {
  if (!summary) return [];
  return summary.subscriptions
    .filter(
      (item) =>
        (item.provider === 'APPLE' || item.provider === 'GOOGLE') &&
        HOLDING_STATUSES.has(item.status),
    )
    .map((item) => item.productId);
}

/**
 * True when access is billed somewhere the store cannot see — buying in-app
 * would charge the athlete twice for the same entitlement.
 */
export function hasActiveWebSubscription(summary: SubscriptionSummary | undefined): boolean {
  if (!summary) return false;
  return summary.subscriptions.some(
    (item) => item.provider === 'STRIPE' && HOLDING_STATUSES.has(item.status),
  );
}

/**
 * Compares by product id, not tier: a Supporter-monthly athlete must still be
 * able to move to Supporter-annual.
 */
export function planChangeKind(input: {
  pkg: Pick<StorePackage, 'productId' | 'tier' | 'period'>;
  currentTier: SubscriptionTier;
  activeProductIds: readonly string[];
}): PlanChangeKind {
  const { pkg, currentTier, activeProductIds } = input;
  if (activeProductIds.includes(pkg.productId)) return 'current';
  // No store product held: nothing to switch from, even if a web plan is active.
  if (activeProductIds.length === 0) return 'new';
  if (TIER_RANK[pkg.tier] > TIER_RANK[currentTier]) return 'upgrade';
  if (TIER_RANK[pkg.tier] < TIER_RANK[currentTier]) return 'downgrade';
  return 'switch-period';
}

export function planActionLabel(
  kind: PlanChangeKind,
  pkg: Pick<StorePackage, 'tier' | 'period' | 'price'>,
): string {
  const tierName = pkg.tier === 'PRO' ? 'Pro' : 'Supporter';
  switch (kind) {
    case 'current':
      return t('Current plan');
    case 'upgrade':
      return t('Upgrade to {tierName} · {price}', { tierName, price: pkg.price });
    case 'downgrade':
      return t('Switch to {tierName} · {price}', { tierName, price: pkg.price });
    case 'switch-period':
      return pkg.period === 'ANNUAL'
        ? t('Switch to annual · {price}', { price: pkg.price })
        : t('Switch to monthly · {price}', { price: pkg.price });
    default:
      return t('Subscribe · {price}', { price: pkg.price });
  }
}

export function formatRenewalNotice(
  autoRenew: boolean | null,
  entitlementEnd: string | null,
): string | null {
  // An expired subscription still has its renewal setting, but nothing is ahead.
  if (!entitlementEnd || !(Date.parse(entitlementEnd) > Date.now())) return null;
  const dateStr = new Date(entitlementEnd).toLocaleDateString(dateLocale());
  if (autoRenew === true) {
    return t('Renews automatically on {dateStr}', { dateStr });
  }
  if (autoRenew === false) {
    return t('Cancels automatically on {dateStr} (Access through {dateStr})', { dateStr });
  }
  return t('Access through {dateStr}', { dateStr });
}
