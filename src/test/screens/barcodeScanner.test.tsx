import { act, fireEvent, render, screen } from '@testing-library/react';
import { Linking, Platform } from 'react-native';
import { afterEach, describe, expect, it, vi } from 'vitest';

const permission = vi.hoisted(() => ({
  current: { granted: false, canAskAgain: true },
  request: vi.fn(),
}));
const camera = vi.hoisted(() => ({
  scan: undefined as ((event: { data: string; type: string }) => void) | undefined,
}));
const lookupFoodBarcode = vi.hoisted(() => vi.fn());
// The scanner loads the camera with `require`, which `vi.mock` doesn't reach.
await vi.hoisted(async () => {
  const Module = (await import('node:module')).default as unknown as {
    _load: (id: string, ...rest: unknown[]) => unknown;
  };
  const load = Module._load;
  Module._load = (id, ...rest) =>
    id === 'expo-camera'
      ? {
          CameraView: (props: { onBarcodeScanned?: typeof camera.scan }) => {
            camera.scan = props.onBarcodeScanned;
            return null;
          },
          useCameraPermissions: () => [permission.current, permission.request],
        }
      : load(id, ...rest);
});
vi.mock('@/src/features/nutrition/api', () => ({ lookupFoodBarcode }));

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

it('drops the product of a scan that was canceled', async () => {
  permission.current = { granted: true, canAskAgain: true };
  let found!: (item: unknown) => void;
  lookupFoodBarcode.mockReturnValue(new Promise((resolve) => (found = resolve)));
  const onSelectFoodItem = vi.fn();
  const scanner = (visible: boolean) => (
    <BarcodeScannerModal visible={visible} onClose={vi.fn()} onSelectFoodItem={onSelectFoodItem} />
  );
  const view = render(scanner(true));
  act(() => {
    camera.scan?.({ data: '5449000000996', type: 'ean13' });
  });
  expect(lookupFoodBarcode).toHaveBeenCalledOnce();
  view.rerender(scanner(false));
  await act(async () => found({ name: 'Cola' }));
  expect(onSelectFoodItem).not.toHaveBeenCalled();
});
