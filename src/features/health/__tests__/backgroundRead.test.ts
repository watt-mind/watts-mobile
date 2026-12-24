import { afterEach, describe, expect, it, vi } from 'vitest';

const { platform, appState, health } = vi.hoisted(() => ({
  platform: { OS: 'ios' },
  appState: { currentState: 'background' },
  health: {
    isProtectedDataAvailable: vi.fn(() => true),
    getSdkStatus: vi.fn(async () => 3),
    initialize: vi.fn(async () => true),
    getGrantedPermissions: vi.fn(async (): Promise<{ recordType: string }[]> => []),
    SdkAvailabilityStatus: { SDK_AVAILABLE: 3 },
  },
}));
vi.mock('react-native', () => ({ Platform: platform, AppState: appState }));
vi.mock('@kingstinct/react-native-healthkit', () => health);
vi.mock('react-native-health-connect', () => health);

import { canReadHealthDataNow } from '../backgroundTask';

afterEach(() => {
  appState.currentState = 'background';
});

describe('canReadHealthDataNow', () => {
  it('waits on iOS until the device is unlocked', async () => {
    platform.OS = 'ios';
    health.isProtectedDataAvailable.mockReturnValue(false);
    expect(await canReadHealthDataNow()).toBe(false);
    health.isProtectedDataAvailable.mockReturnValue(true);
    expect(await canReadHealthDataNow()).toBe(true);
  });

  it('needs the background grant on Android, except while the app is open', async () => {
    platform.OS = 'android';
    health.getGrantedPermissions.mockResolvedValue([{ recordType: 'Steps' }]);
    expect(await canReadHealthDataNow()).toBe(false);
    health.getGrantedPermissions.mockResolvedValue([{ recordType: 'BackgroundAccessPermission' }]);
    expect(await canReadHealthDataNow()).toBe(true);
    health.getGrantedPermissions.mockResolvedValue([]);
    appState.currentState = 'active';
    expect(await canReadHealthDataNow()).toBe(true);
  });
});
