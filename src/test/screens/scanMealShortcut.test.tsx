import { render } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

const { push, launchAction, routing } = vi.hoisted(() => ({
  push: vi.fn(),
  launchAction: { id: 'scan-meal' },
  routing: { callback: null as ((action: { id: string }) => boolean) | null },
}));
vi.mock('expo-router', () => ({ router: { push } }));
vi.mock('expo-quick-actions', () => ({ initial: launchAction }));
// The library passes the launch action to the callback on every mount.
vi.mock('expo-quick-actions/router', async () => {
  const { useEffect } = await import('react');
  return {
    useQuickActionRouting: (callback: (action: { id: string }) => boolean) =>
      useEffect(() => {
        routing.callback = callback;
        callback(launchAction);
      }, [callback]),
  };
});

import { ScanMealQuickActionBridge } from '@/src/linking/ScanMealQuickActionBridge';

it('opens the camera once for the shortcut that launched the app, and for each later one', () => {
  render(<ScanMealQuickActionBridge />).unmount();
  render(<ScanMealQuickActionBridge />);
  expect(push).toHaveBeenCalledTimes(1);

  routing.callback?.({ id: 'scan-meal' });
  expect(push).toHaveBeenCalledTimes(2);
});
