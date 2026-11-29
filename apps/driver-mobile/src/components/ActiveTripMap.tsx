import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { MapPinOff, Navigation, RefreshCw } from 'lucide-react-native';
import { Colors, Radius, Spacing } from '../theme/tokens';
import { GeoPoint } from '../types/driver.types';
import { useForegroundGps } from '../hooks/useForegroundGps';

interface ActiveTripMapProps {
  pickupLocation: string;
  destination: string;
  pickupCoords?: GeoPoint;
  destinationCoords?: GeoPoint;
  trail?: GeoPoint[];
  plannedRoute?: GeoPoint[] | null;
}

export const ActiveTripMap: React.FC<ActiveTripMapProps> = ({
  trail,
  plannedRoute,
}) => {
  const { status, coords, errorMessage, retry } = useForegroundGps(true);

  if (status === 'loading' && !coords) {
    return (
      <View style={styles.stateBox}>
        <ActivityIndicator size="small" color={Colors.primaryBlack} />
        <Text style={styles.stateTitle}>Acquiring Device GPS...</Text>
      </View>
    );
  }

  if (status === 'denied' || status === 'services_disabled' || (status === 'unavailable' && !coords)) {
    return (
      <View style={styles.stateBox}>
        <MapPinOff size={26} color={Colors.error} />
        <Text style={styles.stateTitle}>GPS Unavailable</Text>
        <Text style={styles.stateSubtitle}>{errorMessage || 'Enable location permissions.'}</Text>
        <Pressable onPress={retry} style={styles.retryBtn}>
          <RefreshCw size={14} color={Colors.cardWhite} />
          <Text style={styles.retryBtnText}>Retry</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.stateBox}>
      <Navigation size={24} color={Colors.primaryBlack} />
      <Text style={styles.stateTitle}>Live GPS Telemetry Active</Text>
      <Text style={styles.stateSubtitle}>
        {coords
          ? `Lat ${coords.latitude.toFixed(5)}, Lon ${coords.longitude.toFixed(5)}`
          : 'Waiting for coordinates'}
        {trail && trail.length > 0 ? ` • ${trail.length} GPS point(s)` : ''}
        {plannedRoute && plannedRoute.length > 0 ? ` • ORS Route Loaded` : ''}
      </Text>
      <Text style={styles.attribution}>
        Native OpenFreeMap (MapLibre) renders on Android/iOS development builds.
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  stateBox: {
    height: 180,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.cardWhite,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.lg,
    gap: 8,
  },
  stateTitle: { fontSize: 15, fontWeight: '700', color: Colors.primaryBlack },
  stateSubtitle: { fontSize: 12, color: Colors.secondaryText, textAlign: 'center' },
  attribution: { fontSize: 11, color: Colors.secondaryText, textAlign: 'center', marginTop: 4 },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.primaryBlack,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: Radius.md,
  },
  retryBtnText: { color: Colors.cardWhite, fontSize: 12, fontWeight: '700' },
});
