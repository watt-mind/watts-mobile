import { afterEach, describe, expect, it, vi } from 'vitest';

import { formatProviderSubscriptionStatus, formatRenewalNotice } from '../adapters';

describe('subscription formatting helpers', () => {
  afterEach(() => vi.useRealTimers());

  it('formats provider subscription statuses with urgency indicators', () => {
    expect(formatProviderSubscriptionStatus('ACTIVE')).toEqual({
      label: 'Active',
      isUrgent: false,
      colorClass: 'text-success',
    });

    expect(formatProviderSubscriptionStatus('PAST_DUE')).toEqual({
      label: 'Past Due — Action Required',
      isUrgent: true,
      colorClass: 'text-danger font-semibold',
    });

    expect(formatProviderSubscriptionStatus('BILLING_RETRY')).toEqual({
      label: 'Billing Retry — Action Required',
      isUrgent: true,
      colorClass: 'text-modify font-semibold',
    });

    expect(formatProviderSubscriptionStatus('GRACE_PERIOD')).toEqual({
      label: 'Grace Period — Update Payment Method',
      isUrgent: true,
      colorClass: 'text-modify font-semibold',
    });

    expect(formatProviderSubscriptionStatus('CANCELED')).toEqual({
      label: 'Canceled',
      isUrgent: false,
      colorClass: 'text-text-muted',
    });
  });

  it('formats renewal notice correctly based on autoRenew and entitlementEnd', () => {
    vi.useFakeTimers({ now: new Date('2026-08-01T00:00:00.000Z') });
    expect(formatRenewalNotice(null, null)).toBeNull();
    const date = '2026-08-15T00:00:00.000Z';
    const formattedDate = new Date(date).toLocaleDateString();

    expect(formatRenewalNotice(true, date)).toBe(`Renews automatically on ${formattedDate}`);
    expect(formatRenewalNotice(false, date)).toBe(
      `Cancels automatically on ${formattedDate} (Access through ${formattedDate})`,
    );
    expect(formatRenewalNotice(null, date)).toBe(`Access through ${formattedDate}`);
  });

  it('announces nothing once the access has ended', () => {
    vi.useFakeTimers({ now: new Date('2026-08-16T00:00:00.000Z') });
    const ended = '2026-08-15T00:00:00.000Z';
    for (const autoRenew of [true, false, null]) {
      expect(formatRenewalNotice(autoRenew, ended)).toBeNull();
    }
  });
});
