import { useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, Text, useColorScheme, View } from 'react-native';

import { GOOGLE_MAPS_API_KEY } from '@/src/config/env';
import { extent } from '@/src/lib/extent';
import { useThemeColors } from '@/src/theme/useThemeColors';
import { t } from '@/src/i18n';

type MapsModule = typeof import('react-native-maps');

let Maps: MapsModule | null = null;

try {
  // Optional native module — keep require so Metro can still bundle without a rebuild.
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- graceful missing-binary fallback
  Maps = require('react-native-maps') as MapsModule;
} catch {
  // Graceful fallback if native module is not compiled yet
}

type Props = {
  coordinates: { latitude: number; longitude: number }[];
};

function MapUnavailable({ message }: { message: string }) {
  return (
    <View className="mt-6 h-[200px] w-full items-center justify-center rounded-xl border border-border bg-card/40 p-4">
      <Text className="text-sm font-medium text-danger">{t('Route map preview unavailable')}</Text>
      <Text className="mt-1 text-center text-xs text-text-muted">{message}</Text>
    </View>
  );
}

export function ActivityMap({ coordinates }: Props) {
  const theme = useThemeColors();
  const colorScheme = useColorScheme();
  const mapRef = useRef<InstanceType<MapsModule['default']>>(null);
  const [mapReady, setMapReady] = useState(false);

  useEffect(() => {
    if (!mapReady || coordinates.length === 0) return;
    // Small timeout to ensure Android rendering is ready to fit bounds
    const timer = setTimeout(() => {
      mapRef.current?.fitToCoordinates(coordinates, {
        edgePadding: { top: 30, right: 30, bottom: 30, left: 30 },
        animated: false,
      });
    }, 100);
    return () => clearTimeout(timer);
  }, [coordinates, mapReady]);

  if (coordinates.length === 0) {
    return null;
  }

  if (!Maps) {
    return (
      <MapUnavailable message={t('A native binary rebuild is required to link map modules.')} />
    );
  }
  const { default: MapView, Marker, Polyline } = Maps;

  // Google Maps SDK crashes on attach when the Android manifest key is missing.
  if (Platform.OS === 'android' && !GOOGLE_MAPS_API_KEY) {
    return (
      <MapUnavailable
        message={t('Set GOOGLE_MAPS_API_KEY in .env and rebuild the Android binary.')}
      />
    );
  }

  // Calculate bounding box for initialRegion fallback
  const { min: minLat, max: maxLat } = extent(coordinates.map((c) => c.latitude));
  const { min: minLng, max: maxLng } = extent(coordinates.map((c) => c.longitude));

  const initialRegion = {
    latitude: (minLat + maxLat) / 2,
    longitude: (minLng + maxLng) / 2,
    latitudeDelta: Math.max((maxLat - minLat) * 1.3, 0.005),
    longitudeDelta: Math.max((maxLng - minLng) * 1.3, 0.005),
  };

  const startPoint = coordinates[0];
  const endPoint = coordinates[coordinates.length - 1];

  return (
    <View className="mt-6">
      <Text
        accessibilityRole="header"
        className="mb-3 text-xs uppercase tracking-wide text-text-muted"
      >
        {t('Route Map')}
      </Text>
      <View
        className="h-[200px] w-full overflow-hidden rounded-xl border border-border bg-card/50"
        accessible
        accessibilityRole="image"
        accessibilityLabel={t('Route Map')}
      >
        <MapView
          ref={mapRef}
          // NativeWind only maps className for components it knows, and this isn't one.
          style={StyleSheet.absoluteFill}
          userInterfaceStyle={colorScheme === 'light' ? 'light' : 'dark'}
          initialRegion={initialRegion}
          onMapReady={() => setMapReady(true)}
          showsUserLocation={false}
          showsMyLocationButton={false}
          showsCompass={false}
          rotateEnabled={false}
          pitchEnabled={false}
        >
          <Polyline coordinates={coordinates} strokeColor={theme.brandOnSurface} strokeWidth={3} />
          {startPoint ? (
            <Marker coordinate={startPoint} title={t('Start')} pinColor="green" />
          ) : null}
          {endPoint ? <Marker coordinate={endPoint} title={t('End')} pinColor="red" /> : null}
        </MapView>
      </View>
    </View>
  );
}
