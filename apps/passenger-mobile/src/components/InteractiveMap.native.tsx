import React, { useEffect, useRef } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import MapView, { Marker, Polyline, PROVIDER_DEFAULT, PROVIDER_GOOGLE } from 'react-native-maps';
import { Crosshair, WifiOff } from 'lucide-react-native';
import { InteractiveMapProps } from './InteractiveMap';
import { theme } from '../theme';

const HAS_GOOGLE_MAPS_CONFIG = Boolean(process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY);
const DEFAULT_GONDAR_COORDS = { latitude: 12.6074, longitude: 37.4589 };

export const InteractiveMap: React.FC<InteractiveMapProps> = ({
  pickupCoords,
  destinationCoords,
  driverCoords,
  trail,
  plannedRoute,
  height = 240,
  style,
  isOffline = false,
}) => {
  const mapRef = useRef<MapView | null>(null);
  const center = driverCoords || pickupCoords || DEFAULT_GONDAR_COORDS;

  useEffect(() => {
    if (driverCoords && mapRef.current) {
      mapRef.current.animateCamera(
        {
          center: {
            latitude: driverCoords.latitude,
            longitude: driverCoords.longitude,
          },
        },
        { duration: 500 }
      );
    }
  }, [driverCoords?.latitude, driverCoords?.longitude]);

  const handleRecenter = () => {
    if (!mapRef.current) return;
    mapRef.current.animateToRegion(
      {
        latitude: center.latitude,
        longitude: center.longitude,
        latitudeDelta: 0.02,
        longitudeDelta: 0.02,
      },
      350
    );
  };

  return (
    <View style={[styles.container, { height }, style]}>
      <MapView
        ref={mapRef}
        style={StyleSheet.absoluteFillObject}
        provider={HAS_GOOGLE_MAPS_CONFIG ? PROVIDER_GOOGLE : PROVIDER_DEFAULT}
        initialRegion={{
          latitude: center.latitude,
          longitude: center.longitude,
          latitudeDelta: 0.025,
          longitudeDelta: 0.025,
        }}
        showsCompass={false}
        showsScale={false}
      >
        {pickupCoords && (
          <Marker
            coordinate={pickupCoords}
            title="Pickup Zone"
            pinColor="#15803D"
          />
        )}

        {destinationCoords && (
          <Marker
            coordinate={destinationCoords}
            title="Destination"
            pinColor="#B45309"
          />
        )}

        {driverCoords && (
          <Marker
            coordinate={driverCoords}
            title="Kings Taxi Driver"
            description={isOffline ? 'Last known GPS position' : 'Live GPS position'}
            pinColor="#111111"
          />
        )}

        {plannedRoute && plannedRoute.length >= 2 && (
          <Polyline
            coordinates={plannedRoute}
            strokeColor="#2563EB"
            strokeWidth={3}
            lineDashPattern={[6, 4]}
          />
        )}

        {trail && trail.length >= 2 && (
          <Polyline
            coordinates={trail}
            strokeColor="#111111"
            strokeWidth={4}
          />
        )}
      </MapView>

      <View style={styles.overlayTop}>
        <View style={[styles.badge, isOffline && styles.badgeOffline]}>
          {isOffline ? (
            <WifiOff size={12} color="#B45309" />
          ) : (
            <View style={styles.liveDot} />
          )}
          <Text style={[styles.badgeText, isOffline && styles.badgeTextOffline]}>
            {isOffline ? 'OFFLINE • LAST KNOWN GPS' : 'LIVE GPS TRACKING'}
          </Text>
        </View>

        <TouchableOpacity onPress={handleRecenter} style={styles.recenterBtn} activeOpacity={0.8}>
          <Crosshair size={16} color={theme.colors.primaryDark} />
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: '100%',
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: '#E5E7EB',
  },
  overlayTop: {
    position: 'absolute',
    top: 10,
    left: 10,
    right: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(17, 17, 17, 0.85)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  badgeOffline: {
    backgroundColor: 'rgba(254, 243, 199, 0.95)',
  },
  liveDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#22C55E',
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  badgeTextOffline: {
    color: '#B45309',
  },
  recenterBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
