/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md */
import { useAnnounce } from '@/src/hooks/useAnnounce';
import { useEffect, useRef, useState } from 'react';
import { AppState, Linking, Modal, Platform, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppIcon } from '@/src/components/AppIcon';
import { Button } from '@/src/components/Button';
import { Spinner } from '@/src/components/Spinner';
import { lookupFoodBarcode, type FoodItemResult } from './api';
import { hapticError, hapticLight, hapticSuccess } from '@/src/lib/haptics';
import { useThemeColors } from '@/src/theme/useThemeColors';
import { t } from '@/src/i18n';

// Safe native module access — avoids Metro runtime crashes when running an un-linked dev client binary
let ExpoCameraModule: typeof import('expo-camera') | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  ExpoCameraModule = require('expo-camera');
} catch {
  ExpoCameraModule = null;
}

const useCameraPermissionsHook =
  ExpoCameraModule?.useCameraPermissions ??
  function useFallbackPermissions(): [
    null,
    () => Promise<{ granted: false; status: 'denied' }>,
    undefined,
  ] {
    return [null, async () => ({ granted: false, status: 'denied' }), undefined];
  };

export interface BarcodeScannerModalProps {
  visible: boolean;
  onClose: () => void;
  /**
   * Reports a scanned item. The scanner does not close itself — the parent decides when,
   * so it can wait for `onDismissed` before presenting another modal.
   */
  onSelectFoodItem: (item: FoodItemResult) => void;
  /** Fires once the modal has finished dismissing. iOS only (RN Modal.onDismiss). */
  onDismissed?: () => void;
}

function NativeScannerContent({
  onClose,
  onSelectFoodItem,
}: {
  onClose: () => void;
  onSelectFoodItem: (item: FoodItemResult) => void;
}) {
  const theme = useThemeColors();

  const insets = useSafeAreaInsets();

  const [permission, requestPermission, refreshPermission] = useCameraPermissionsHook();
  const askedRef = useRef(false);
  // Opening the scanner is the request: ask right away instead of explaining it first.
  useEffect(() => {
    if (!permission || permission.granted || askedRef.current) return;
    // Android can report a dialog that was only dismissed as blocked, and asking corrects that.
    if (!permission.canAskAgain && Platform.OS !== 'android') return;
    askedRef.current = true;
    void requestPermission();
  }, [permission, requestPermission]);
  // Back from Settings.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refreshPermission?.();
    });
    return () => subscription.remove();
  }, [refreshPermission]);

  const [isSearching, setIsSearching] = useState(false);
  const [notFoundBarcode, setNotFoundBarcode] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  useAnnounce(errorMsg);
  const isHandlingRef = useRef(false);
  // This content unmounts when the scanner closes; a lookup that is still running is then void.
  const isOpenRef = useRef(true);
  useEffect(() => {
    isOpenRef.current = true;
    return () => {
      isOpenRef.current = false;
    };
  }, []);

  const CameraView = ExpoCameraModule?.CameraView;

  const handleBarcodeScanned = async (event: { data: string; type: string }) => {
    const rawBarcode = event.data?.trim();
    if (!rawBarcode || isHandlingRef.current || isSearching) return;

    isHandlingRef.current = true;
    setIsSearching(true);
    setNotFoundBarcode(null);
    setErrorMsg(null);

    try {
      const item = await lookupFoodBarcode(rawBarcode);
      if (!isOpenRef.current) return;
      if (item) {
        hapticSuccess();
        // The parent closes the scanner and sequences the next modal — closing here would
        // present the portion calculator while this one is still dismissing.
        onSelectFoodItem(item);
      } else {
        hapticError();
        setNotFoundBarcode(rawBarcode);
      }
    } catch (err) {
      if (!isOpenRef.current) return;
      hapticError();
      setErrorMsg(err instanceof Error ? err.message : t('Failed to lookup barcode'));
    } finally {
      setIsSearching(false);
      setTimeout(() => {
        isHandlingRef.current = false;
      }, 1500);
    }
  };

  const handleRescan = () => {
    hapticLight();
    setNotFoundBarcode(null);
    setErrorMsg(null);
    isHandlingRef.current = false;
  };

  if (!CameraView) return null;

  return (
    <View testID="barcode-scanner-modal" className="flex-1 bg-black">
      {!permission?.granted ? (
        <View className="flex-1 items-center justify-center bg-surface px-6">
          <View className="mb-4 h-16 w-16 items-center justify-center rounded-full border border-border bg-card">
            <AppIcon name="camera" size={28} tintColor={theme.brandOnSurface} />
          </View>
          <Text
            accessibilityRole="header"
            className="text-center text-xl font-bold text-text-primary"
          >
            {t('Camera access is off')}
          </Text>
          <Text className="mt-2 max-w-xs text-center text-sm leading-5 text-text-muted">
            {t(
              'Coach Watts needs the camera to scan food package barcodes. You can also search for the food by name.',
            )}
          </Text>

          <View className="mt-8 w-full max-w-xs gap-3">
            {permission?.canAskAgain === false ? (
              <Button label={t('Open Settings')} onPress={() => void Linking.openSettings()} />
            ) : (
              <Button label={t('Continue')} onPress={() => void requestPermission()} />
            )}
            <Button
              label={t('Close')}
              variant="secondary"
              testID="barcode-scanner-close"
              onPress={onClose}
            />
          </View>
        </View>
      ) : (
        <CameraView
          style={{ flex: 1 }}
          facing="back"
          barcodeScannerSettings={{
            barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e', 'code128', 'code39', 'qr'],
          }}
          onBarcodeScanned={
            isSearching || notFoundBarcode || errorMsg ? undefined : handleBarcodeScanned
          }
        >
          {/* Header overlay */}
          <View
            className="flex-row items-center justify-between bg-black/50 pb-4"
            style={{
              paddingTop: insets.top + 12,
              paddingLeft: insets.left + 24,
              paddingRight: insets.right + 24,
            }}
          >
            <View className="flex-1 pr-3">
              <Text
                accessibilityRole="header"
                className="text-lg font-bold"
                style={{ color: '#ffffff' }}
              >
                {t('Scan Barcode')}
              </Text>
              <Text className="text-xs" style={{ color: 'rgba(255, 255, 255, 0.7)' }}>
                {t('Align the food barcode inside the frame')}
              </Text>
            </View>
            <Pressable
              testID="barcode-scanner-close"
              accessibilityRole="button"
              accessibilityLabel={t('Close scanner')}
              hitSlop={8}
              onPress={onClose}
              className="h-9 w-9 items-center justify-center rounded-full bg-white/20 active:opacity-70"
            >
              <AppIcon name="x" size={18} tintColor="#FFFFFF" />
            </Pressable>
          </View>

          {/* Viewfinder Target Frame */}
          <View
            className="flex-1 items-center justify-center"
            style={{ paddingLeft: insets.left + 32, paddingRight: insets.right + 32 }}
          >
            <View className="relative h-56 w-full max-w-xs overflow-hidden rounded-2xl border-2 border-brand/80 bg-transparent">
              {/* Corner markers */}
              <View className="absolute left-0 top-0 h-6 w-6 border-l-4 border-t-4 border-brand" />
              <View className="absolute right-0 top-0 h-6 w-6 border-r-4 border-t-4 border-brand" />
              <View className="absolute bottom-0 left-0 h-6 w-6 border-b-4 border-l-4 border-brand" />
              <View className="absolute bottom-0 right-0 h-6 w-6 border-b-4 border-r-4 border-brand" />

              {/* Laser scan line indicator */}
              <View className="absolute left-4 right-4 top-1/2 h-0.5 bg-brand opacity-80" />
            </View>

            {/* Status Banner */}
            {isSearching ? (
              <View className="mt-6 flex-row items-center gap-2 rounded-xl bg-black/80 px-4 py-2.5">
                <Spinner size="small" />
                <Text className="text-sm font-medium" style={{ color: '#ffffff' }}>
                  {t('Looking up barcode...')}
                </Text>
              </View>
            ) : notFoundBarcode ? (
              <View className="mt-6 w-full max-w-xs items-center rounded-xl border border-danger/40 bg-card p-4">
                <Text className="text-sm font-bold text-danger">{t('Barcode Not Found')}</Text>
                <Text className="mt-1 text-center text-xs text-text-muted">
                  {t('Barcode {notFoundBarcode} is not in our global database yet.', {
                    notFoundBarcode,
                  })}
                </Text>
                <View className="mt-3 flex-row gap-2">
                  <Button label={t('Try Scanning Again')} onPress={handleRescan} />
                </View>
              </View>
            ) : errorMsg ? (
              <View className="mt-6 w-full max-w-xs items-center rounded-xl border border-danger/40 bg-card p-4">
                <Text className="text-sm font-bold text-danger">{t('Scanner Error')}</Text>
                <Text
                  accessibilityLiveRegion="polite"
                  className="mt-1 text-center text-xs text-text-muted"
                >
                  {errorMsg}
                </Text>
                <Button label={t('Retry')} className="mt-3" onPress={handleRescan} />
              </View>
            ) : (
              <Text
                className="mt-6 rounded-full bg-black/60 px-4 py-2 text-center text-xs font-medium"
                style={{ color: 'rgba(255, 255, 255, 0.8)' }}
              >
                {t('Position camera over product barcode')}
              </Text>
            )}
          </View>

          {/* Bottom Actions */}
          <View
            className="items-center bg-black/50 pb-12 pt-4"
            style={{ paddingLeft: insets.left + 24, paddingRight: insets.right + 24 }}
          >
            <Pressable
              accessibilityRole="button"
              onPress={onClose}
              className="rounded-full bg-white/20 px-4 py-2 active:opacity-70"
            >
              <Text className="text-sm font-semibold" style={{ color: '#ffffff' }}>
                {t('Cancel & Search Manually')}
              </Text>
            </Pressable>
          </View>
        </CameraView>
      )}
    </View>
  );
}

export function BarcodeScannerModal({
  visible,
  onClose,
  onSelectFoodItem,
  onDismissed,
}: BarcodeScannerModalProps) {
  const theme = useThemeColors();

  const hasNativeModule = Boolean(ExpoCameraModule?.CameraView);

  // Deliberately not `if (!visible) return null`: RN keeps the Modal mounted through its
  // dismissal animation so onDismiss can fire, and unmounting here would cut that short.
  // The camera itself is gated on `visible` below so it still tears down on close.
  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={onClose}
      onDismiss={onDismissed}
    >
      {!hasNativeModule ? (
        <View
          testID="barcode-scanner-modal"
          className="flex-1 items-center justify-center bg-surface px-6"
        >
          <View className="mb-4 h-16 w-16 items-center justify-center rounded-full border border-border bg-card">
            <AppIcon name="camera" size={28} tintColor={theme.brandOnSurface} />
          </View>
          <Text className="text-center text-xl font-bold text-text-primary">
            {'Rebuild Dev Client Required'}
          </Text>
          <Text className="mt-2 max-w-xs text-center text-sm leading-5 text-text-muted">
            The native module &apos;ExpoCamera&apos; is not linked in your running dev client
            binary. Run <Text className="font-mono text-brand">pnpm ios</Text> or{' '}
            <Text className="font-mono text-brand">pnpm android</Text> to compile camera support
            into the app.
          </Text>

          <View className="mt-8 w-full max-w-xs">
            <Button
              label={t('Dismiss & Search Manually')}
              testID="barcode-scanner-close"
              onPress={onClose}
            />
          </View>
        </View>
      ) : visible ? (
        <NativeScannerContent onClose={onClose} onSelectFoodItem={onSelectFoodItem} />
      ) : null}
    </Modal>
  );
}
