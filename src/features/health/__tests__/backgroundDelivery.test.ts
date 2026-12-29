import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { appState, health, runHealthSyncPass } = vi.hoisted(() => ({
  appState: { currentState: 'active' },
  health: {
    onChange: () => {},
    isHealthDataAvailable: () => true,
    isProtectedDataAvailable: () => true,
    configureBackgroundTypes: vi.fn(async () => true),
    disableAllBackgroundDelivery: vi.fn(async () => true),
    clearBackgroundTypes: vi.fn(async () => true),
    subscribeToChanges: vi.fn(),
    UpdateFrequency: { hourly: 2 },
  },
  runHealthSyncPass: vi.fn(async () => ({})),
}));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' }, AppState: appState }));
vi.mock('@kingstinct/react-native-healthkit', () => health);
vi.mock('expo-background-task', () => ({}));
vi.mock('expo-task-manager', () => ({ isAvailableAsync: async () => false }));
vi.mock('../orchestrator', () => ({ runHealthSyncPass }));
vi.mock('../watermarks', () => ({ noteHealthKitChange: vi.fn() }));
import {
  registerHealthSyncBackgroundTask,
  unregisterHealthSyncBackgroundTask,
} from '../backgroundTask';
import { noteHealthKitChange } from '../watermarks';

describe('HealthKit changes', () => {
  beforeEach(async () => {
    vi.useFakeTimers();
    runHealthSyncPass.mockClear();
    health.subscribeToChanges.mockImplementation((_type: string, onChange: () => void) => {
      health.onChange = onChange;
      return { remove: () => true };
    });
    await registerHealthSyncBackgroundTask();
  });
  afterEach(() => {
    vi.useRealTimers();
    appState.currentState = 'active';
  });

  it('syncs once for several changes', async () => {
    health.onChange();
    health.onChange();
    await vi.advanceTimersByTimeAsync(5000);
    expect(noteHealthKitChange).toHaveBeenCalledWith('workout');
    expect(runHealthSyncPass).toHaveBeenCalledTimes(1);
  });

  it('syncs sooner when iOS woke the app in the background', async () => {
    appState.currentState = 'background';
    health.onChange();
    await vi.advanceTimersByTimeAsync(1000);
    expect(runHealthSyncPass).toHaveBeenCalledTimes(1);
  });

  it('does not sync after sync was turned off', async () => {
    health.onChange();
    await unregisterHealthSyncBackgroundTask();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(runHealthSyncPass).not.toHaveBeenCalled();
  });
});
