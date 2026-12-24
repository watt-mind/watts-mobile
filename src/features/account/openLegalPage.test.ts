import { beforeEach, describe, expect, it, vi } from 'vitest';

const { alert, openBrowserAsync, openURL } = vi.hoisted(() => ({
  alert: vi.fn(),
  openBrowserAsync: vi.fn(),
  openURL: vi.fn(),
}));

vi.mock('react-native', () => ({ Alert: { alert }, Linking: { openURL } }));
vi.mock('expo-web-browser', () => ({ openBrowserAsync }));

import { openLegalPage } from './openLegalPage';
import { PRIVACY_POLICY_URL } from './paths';

describe('openLegalPage', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('opens the page inside the app', async () => {
    openBrowserAsync.mockResolvedValue({ type: 'cancel' });
    await openLegalPage(PRIVACY_POLICY_URL);
    expect(openBrowserAsync).toHaveBeenCalledWith(PRIVACY_POLICY_URL);
    expect(openURL).not.toHaveBeenCalled();
  });

  it('falls back to the system browser', async () => {
    openBrowserAsync.mockRejectedValue(new Error('no browser'));
    openURL.mockResolvedValue(true);
    await openLegalPage(PRIVACY_POLICY_URL);
    expect(openURL).toHaveBeenCalledWith(PRIVACY_POLICY_URL);
    expect(alert).not.toHaveBeenCalled();
  });

  it('shows the address instead of failing silently when nothing can open it', async () => {
    openBrowserAsync.mockRejectedValue(new Error('no browser'));
    openURL.mockRejectedValue(new Error('Unable to open URL'));
    await expect(openLegalPage(PRIVACY_POLICY_URL)).resolves.toBeUndefined();
    expect(alert).toHaveBeenCalledWith(expect.stringContaining(PRIVACY_POLICY_URL));
  });
});
