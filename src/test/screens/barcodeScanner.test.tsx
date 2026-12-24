import { fireEvent, render, screen } from '@testing-library/react';
import { Linking, Platform } from 'react-native';
import { afterEach, describe, expect, it, vi } from 'vitest';

const permission = vi.hoisted(() => ({
  current: { granted: false, canAskAgain: true },
  request: vi.fn(),
}));
// The scanner loads the camera with `require`, which `vi.mock` doesn't reach.
await vi.hoisted(async () => {
  const Module = (await import('node:module')).default as unknown as {
    _load: (id: string, ...rest: unknown[]) => unknown;
  };
  const load = Module._load;
  Module._load = (id, ...rest) =>
    id === 'expo-camera'
      ? {
          CameraView: () => null,
          useCameraPermissions: () => [permission.current, permission.request],
        }
      : load(id, ...rest);
});
vi.mock('@/src/features/nutrition/api', () => ({ lookupFoodBarcode: vi.fn() }));

import { BarcodeScannerModal } from '@/src/features/nutrition/BarcodeScannerModal';

const show = () =>
  render(<BarcodeScannerModal visible onClose={vi.fn()} onSelectFoodItem={vi.fn()} />);

describe('barcode scanner without camera access', () => {
  afterEach(() => vi.restoreAllMocks());

  it('asks for the camera right away', () => {
    permission.current = { granted: false, canAskAgain: true };
    show();
    expect(permission.request).toHaveBeenCalledTimes(1);
  });

  it('leads to Settings once the system will not ask again', () => {
    permission.current = { granted: false, canAskAgain: false };
    const openSettings = vi.fn(async () => undefined);
    (Linking as unknown as { openSettings: unknown }).openSettings = openSettings;
    show();
    expect(permission.request).toHaveBeenCalledTimes(Platform.OS === 'android' ? 1 : 0);
    fireEvent.click(screen.getByText('Open Settings'));
    expect(openSettings).toHaveBeenCalled();
  });
});
