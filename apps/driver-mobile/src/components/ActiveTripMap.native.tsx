import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  Camera,
  CameraRef,
  LineLayer,
  MapView,
  MarkerView,
  ShapeSource,
  UserLocation,
} from '@maplibre/maplibre-react-native';
import { Car, Crosshair, MapPin, MapPinOff, RefreshCw } from 'lucide-react-native';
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

const DEFAULT_MAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';

export const ActiveTripMap: React.FC<ActiveTripMapProps> = ({
  pickupCoords,
  destinationCoords,
  trail,
  plannedRoute,
}) => {
  const { status, coords, errorMessage, retry } = useForegroundGps(true);
  const cameraRef = useRef<CameraRef | null>(null);
  const hasCenteredRef = useRef(false);
  const [mapError, setMapError] = useState(false);

  useEffect(() => {
    if (status === 'ready' && coords && cameraRef.current && !hasCenteredRef.current) {
      hasCenteredRef.current = true;
      cameraRef.current.setCamera({
        centerCoordinate: [coords.longitude, coords.latitude],
        zoomLevel: 14,
        animationDuration: 450,
      });
    }
  }, [status, coords]);

  const plannedRouteGeoJson = useMemo(() => {
    if (!plannedRoute || plannedRoute.length < 2) return null;
    return {
      type: 'Feature' as const,
      properties: {},
      geometry: {
        type: 'LineString' as const,
        coordinates: plannedRoute.map((pt) => [pt.longitude, pt.latitude]),
      },
    };
  }, [plannedRoute]);

  const trailGeoJson = useMemo(() => {
    if (!trail || trail.length < 2) return null;
    return {
      type: 'Feature' as const,
      properties: {},
      geometry: {
        type: 'LineString' as const,
        coordinates: trail.map((pt) => [pt.longitude, pt.latitude]),
      },
    };
  }, [trail]);

  const handleRecenter = () => {
    if (!coords || !cameraRef.current) return;
    cameraRef.current.setCamera({
      centerCoordinate: [coords.longitude, coords.latitude],
      zoomLevel: 14.5,
      animationDuration: 350,
    });
  };

  if (status === 'loading' && !coords) {
    return (
      <View style={styles.stateBox}>
        <ActivityIndicator size="small" color={Colors.primaryBlack} />
        <Text style={styles.stateTitle}>Acquiring Device GPS...</Text>
        <Text style={styles.stateSubtitle}>
          Waiting for foreground location fix from your device.
        </Text>
      </View>
    );
  }

  if (status === 'denied' || status === 'services_disabled' || (status === 'unavailable' && !coords)) {
    return (
      <View style={styles.stateBox}>
        <MapPinOff size={28} color={Colors.error} />
        <Text style={styles.stateTitle}>
          {status === 'denied'
            ? 'Location Permission Denied'
            : status === 'services_disabled'
              ? 'Location Services Disabled'
              : 'GPS Location Unavailable'}
        </Text>
        <Text style={styles.stateSubtitle}>
          {errorMessage || 'Enable foreground GPS access to view your live position on the map.'}
        </Text>
        <View style={styles.stateActions}>
          <Pressable onPress={retry} style={styles.retryBtn}>
            <RefreshCw size={14} color={Colors.cardWhite} />
            <Text style={styles.retryBtnText}>Retry</Text>
          </Pressable>
          {Platform.OS !== 'web' && (
            <Pressable
              onPress={() => void Linking.openSettings()}
              style={styles.settingsBtn}
            >
              <Text style={styles.settingsBtnText}>Open Settings</Text>
            </Pressable>
          )}
        </View>
      </View>
    );
  }

  if (!coords || mapError) {
    return (
      <View style={styles.stateBox}>
        <MapPinOff size={26} color={Colors.secondaryText} />
        <Text style={styles.stateTitle}>Map Temporarily Unavailable</Text>
        <Pressable
          onPress={() => {
            setMapError(false);
            retry();
          }}
          style={styles.retryBtn}
        >
          <RefreshCw size={14} color={Colors.cardWhite} />
          <Text style={styles.retryBtnText}>Retry Map</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.mapContainer}>
      <MapView
        style={StyleSheet.absoluteFillObject}
        mapStyle={DEFAULT_MAP_STYLE_URL}
        attributionEnabled={true}
        logoEnabled={false}
        compassEnabled={false}
        onDidFailLoadingMap={() => setMapError(true)}
      >
        <Camera
          ref={cameraRef}
          defaultSettings={{
            centerCoordinate: [coords.longitude, coords.latitude],
            zoomLevel: 14,
          }}
        />
        <UserLocation visible={true} />

        {plannedRouteGeoJson && (
          <ShapeSource id="driverPlannedRouteSource" shape={plannedRouteGeoJson}>
            <LineLayer
              id="driverPlannedRouteLayer"
              style={{
                lineColor: '#2563EB',
                lineWidth: 4,
                lineDasharray: [2, 1.5],
              }}
            />
          </ShapeSource>
        )}

        {trailGeoJson && (
          <ShapeSource id="driverGpsTrailSource" shape={trailGeoJson}>
            <LineLayer
              id="driverGpsTrailLayer"
              style={{
                lineColor: '#111111',
                lineWidth: 4.5,
              }}
            />
          </ShapeSource>
        )}

        {pickupCoords && (
          <MarkerView coordinate={[pickupCoords.longitude, pickupCoords.latitude]}>
            <View style={[styles.pinBubble, { backgroundColor: '#15803D' }]}>
              <MapPin size={14} color="#FFFFFF" />
            </View>
          </MarkerView>
        )}

        {destinationCoords && (
          <MarkerView coordinate={[destinationCoords.longitude, destinationCoords.latitude]}>
            <View style={[styles.pinBubble, { backgroundColor: '#B45309' }]}>
              <MapPin size={14} color="#FFFFFF" />
            </View>
          </MarkerView>
        )}

        <MarkerView coordinate={[coords.longitude, coords.latitude]}>
          <View style={styles.driverPin}>
            <Car size={15} color="#FFFFFF" />
          </View>
        </MarkerView>
      </MapView>

      <View style={styles.overlayTop}>
        <View style={styles.gpsBadge}>
          <View style={styles.gpsDot} />
          <Text style={styles.gpsBadgeText}>
            OPENFREEMAP • LIVE GPS {coords.accuracy ? `(±${Math.round(coords.accuracy)}m)` : ''}
          </Text>
        </View>

        <Pressable onPress={handleRecenter} style={styles.recenterBtn} hitSlop={8}>
          <Crosshair size={16} color={Colors.primaryBlack} />
        </Pressable>
      </View>

      <View style={styles.attributionPill} pointerEvents="none">
        <Text style={styles.attributionText}>© OpenFreeMap • OpenStreetMap</Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  mapContainer: {
    height: 240,
    borderRadius: Radius.lg,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.lightSilver,
  },
  stateBox: {
    height: 220,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.cardWhite,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.lg,
    gap: 8,
  },
  stateTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: Colors.primaryBlack,
  },
  stateSubtitle: {
    fontSize: 12,
    color: Colors.secondaryText,
    textAlign: 'center',
  },
  stateActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 6,
  },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.primaryBlack,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: Radius.md,
  },
  retryBtnText: {
    color: Colors.cardWhite,
    fontSize: 12,
    fontWeight: '700',
  },
  settingsBtn: {
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: Radius.md,
  },
  settingsBtnText: {
    color: Colors.primaryBlack,
    fontSize: 12,
    fontWeight: '600',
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
  gpsBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(17, 17, 17, 0.85)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  gpsDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#22C55E',
  },
  gpsBadgeText: {
    color: Colors.cardWhite,
    fontSize: 10,
    fontWeight: '700',
  },
  recenterBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinBubble: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  driverPin: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#111111',
    borderWidth: 2,
    borderColor: '#D4AF37',
    alignItems: 'center',
    justifyContent: 'center',
  },
  attributionPill: {
    position: 'absolute',
    bottom: 6,
    left: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.82)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  attributionText: {
    fontSize: 9,
    color: '#374151',
    fontWeight: '600',
  },
});
