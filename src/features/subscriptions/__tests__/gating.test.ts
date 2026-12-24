import { afterEach, describe, expect, it, vi } from 'vitest';

import { isOfficialHostedInstance } from '../gating';

describe('isOfficialHostedInstance', () => {
  it('returns false for null, undefined, or empty instance URL', () => {
    expect(isOfficialHostedInstance(null)).toBe(false);
    expect(isOfficialHostedInstance(undefined)).toBe(false);
    expect(isOfficialHostedInstance('')).toBe(false);
  });

  it('returns false for invalid URL strings', () => {
    expect(isOfficialHostedInstance('not-a-url')).toBe(false);
    expect(isOfficialHostedInstance('ftp://coachwatts.com')).toBe(false);
    expect(isOfficialHostedInstance('http://coachwatts.com')).toBe(false);
  });

  it('returns true for official https://coachwatts.com domain', () => {
    expect(isOfficialHostedInstance('https://coachwatts.com')).toBe(true);
    expect(isOfficialHostedInstance('https://COACHWATTS.COM')).toBe(true);
    expect(isOfficialHostedInstance('https://coachwatts.com/api/')).toBe(true);
  });

  it('returns false for subdomains or alternate domains', () => {
    expect(isOfficialHostedInstance('https://staging.coachwatts.com')).toBe(false);
    expect(isOfficialHostedInstance('https://coachwatts.com.fake.com')).toBe(false);
    expect(isOfficialHostedInstance('https://localhost:3099')).toBe(false);
  });
});

describe('canAcquireNativeSubscription', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  async function gatingWithFlag(value: string) {
    vi.stubEnv('EXPO_PUBLIC_NATIVE_SUBSCRIPTIONS_ENABLED', value);
    vi.resetModules();
    return import('../gating');
  }

  it('is off unless the build opts in', async () => {
    const gating = await gatingWithFlag('');
    expect(gating.canAcquireNativeSubscription('https://coachwatts.com')).toBe(false);
  });

  it('is on for the hosted instance only once the build opts in', async () => {
    const gating = await gatingWithFlag('true');
    expect(gating.canAcquireNativeSubscription('https://coachwatts.com')).toBe(true);
    expect(gating.canAcquireNativeSubscription('https://selfhosted.example.com')).toBe(false);
    expect(gating.canAcquireNativeSubscription(null)).toBe(false);
  });
});
