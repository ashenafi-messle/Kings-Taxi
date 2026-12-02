import React, { Component, ErrorInfo, ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import {
  Camera,
  CameraRef,
  LineLayer,
  MapView,
  MarkerView,
  ShapeSource,
  UserLocation,
} from '@maplibre/maplibre-react-native';
import { Car, Crosshair, MapPin, RefreshCw, WifiOff } from 'lucide-react-native';
import { InteractiveMapProps } from './InteractiveMap';
import { theme } from '../theme';
import { apiFetch } from '../config/api';
import { LocationService } from '../services/location.service';
import { LocationCoordinates } from '../types';

const DEFAULT_MAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';
const DEFAULT_GONDAR_COORDS: LocationCoordinates = { latitude: 12.6074, longitude: 37.4589 };
let cachedMapStyleUrl: string | null = null;

export function isValidMapCoordinate(coord?: Partial<LocationCoordinates> | null): coord is LocationCoordinates {
  if (!coord) return false;
  const lat = Number(coord.latitude);
  const lon = Number(coord.longitude);
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= -90 &&
    lat <= 90 &&
    lon >= -180 &&
    lon <= 180 &&
    !(lat === 0 && lon === 0)
  );
}

interface MapBoundaryProps {
  height: number;
  style?: InteractiveMapProps['style'];
  onRetry: () => void;
  children: ReactNode;
}

interface MapBoundaryState {
  hasError: boolean;
}

class MapNativeErrorBoundary extends Component<MapBoundaryProps, MapBoundaryState> {
  public state: MapBoundaryState = { hasError: false };

  public static getDerivedStateFromError(): MapBoundaryState {
    return { hasError: true };
  }

  public componentDidCatch(error: Error, info: ErrorInfo) {
    console.warn('[InteractiveMap.native] Caught MapLibre render error:', error?.message, info?.componentStack);
  }

  public render() {
    if (this.state.hasError) {
      return (
        <View style={[styles.container, styles.errorBox, { height: this.props.height }, this.props.style]}>
          <Text style={styles.errorTitle}>Map Temporarily Unavailable</Text>
          <Text style={styles.errorSubtitle}>
            Live ride tracking continues below. Tap retry to reload the map view.
          </Text>
          <TouchableOpacity
            onPress={() => {
              this.setState({ hasError: false });
              this.props.onRetry();
            }}
            style={styles.retryBtn}
            activeOpacity={0.8}
          >
            <RefreshCw size={14} color="#FFFFFF" />
            <Text style={styles.retryBtnText}>Retry Map</Text>
          </TouchableOpacity>
        </View>
      );
    }

    return this.props.children;
  }
}

const InteractiveMapInner: React.FC<InteractiveMapProps> = ({
  pickupCoords,
  destinationCoords,
  driverCoords,
  trail,
  plannedRoute,
  permissionGranted,
  height = 240,
  style,
  isOffline = false,
}) => {
  const cameraRef = useRef<CameraRef | null>(null);
  const lastCameraRef = useRef<{ lat: number; lon: number; ts: number } | null>(null);
  const [mapStyleUrl, setMapStyleUrl] = useState<string>(cachedMapStyleUrl || DEFAULT_MAP_STYLE_URL);
  const [isLoadingMap, setIsLoadingMap] = useState(!cachedMapStyleUrl);
  const [mapError, setMapError] = useState(false);
  const [mapRetryKey, setMapRetryKey] = useState(0);
  const [hasLocationPermission, setHasLocationPermission] = useState<boolean>(
    permissionGranted === true
  );

  const safePickupCoords = isValidMapCoordinate(pickupCoords)
    ? { latitude: Number(pickupCoords.latitude), longitude: Number(pickupCoords.longitude) }
    : null;
  const safeDestinationCoords = isValidMapCoordinate(destinationCoords)
    ? { latitude: Number(destinationCoords.latitude), longitude: Number(destinationCoords.longitude) }
    : null;
  const safeDriverCoords = isValidMapCoordinate(driverCoords)
    ? { latitude: Number(driverCoords.latitude), longitude: Number(driverCoords.longitude) }
    : null;

  const center = safeDriverCoords || safePickupCoords || safeDestinationCoords || DEFAULT_GONDAR_COORDS;

  useEffect(() => {
    let active = true;
    if (permissionGranted === false) {
      setHasLocationPermission(false);
      return;
    }
    LocationService.checkPermissions()
      .then((res) => {
        if (active) setHasLocationPermission(Boolean(res.granted));
      })
      .catch(() => {
        if (active) setHasLocationPermission(false);
      });
    return () => {
      active = false;
    };
  }, [permissionGranted]);

  useEffect(() => {
    if (cachedMapStyleUrl) return;
    let mounted = true;
    apiFetch<{ mapStyleUrl?: string }>('/maps/config')
      .then((res) => {
        if (mounted && res.success && res.data?.mapStyleUrl) {
          cachedMapStyleUrl = res.data.mapStyleUrl;
          setMapStyleUrl(res.data.mapStyleUrl);
        }
      })
      .catch(() => {
        // Use default OpenFreeMap style URL
      });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (!safeDriverCoords || !cameraRef.current) return;
    const now = Date.now();
    const prev = lastCameraRef.current;
    const movedEnough =
      !prev ||
      Math.abs(prev.lat - safeDriverCoords.latitude) >= 0.00015 ||
      Math.abs(prev.lon - safeDriverCoords.longitude) >= 0.00015;
    const elapsedEnough = !prev || now - prev.ts >= 1500;
    if (!movedEnough || !elapsedEnough) return;

    lastCameraRef.current = { lat: safeDriverCoords.latitude, lon: safeDriverCoords.longitude, ts: now };
    try {
      cameraRef.current.setCamera({
        centerCoordinate: [safeDriverCoords.longitude, safeDriverCoords.latitude],
        zoomLevel: 14,
        animationDuration: 450,
      });
    } catch {
      // Non-fatal camera update error
    }
  }, [safeDriverCoords?.latitude, safeDriverCoords?.longitude]);

  const plannedRouteGeoJson = useMemo(() => {
    if (!Array.isArray(plannedRoute)) return null;
    const validPts = plannedRoute.filter(isValidMapCoordinate);
    if (validPts.length < 2) return null;
    return {
      type: 'Feature' as const,
      properties: {},
      geometry: {
        type: 'LineString' as const,
        coordinates: validPts.map((pt) => [Number(pt.longitude), Number(pt.latitude)]),
      },
    };
  }, [plannedRoute]);

  const trailGeoJson = useMemo(() => {
    if (!Array.isArray(trail)) return null;
    const validPts = trail.filter(isValidMapCoordinate);
    if (validPts.length < 2) return null;
    return {
      type: 'Feature' as const,
      properties: {},
      geometry: {
        type: 'LineString' as const,
        coordinates: validPts.map((pt) => [Number(pt.longitude), Number(pt.latitude)]),
      },
    };
  }, [trail]);

  const handleRecenter = () => {
    if (!isValidMapCoordinate(center)) return;
    try {
      cameraRef.current?.setCamera({
        centerCoordinate: [center.longitude, center.latitude],
        zoomLevel: 14,
        animationDuration: 350,
      });
    } catch {
      // Non-fatal camera recenter error
    }
  };

  if (mapError) {
    return (
      <View style={[styles.container, styles.errorBox, { height }, style]}>
        <Text style={styles.errorTitle}>Unable to load OpenFreeMap tiles</Text>
        <Text style={styles.errorSubtitle}>Check your network connection and retry.</Text>
        <TouchableOpacity
          onPress={() => {
            setMapError(false);
            setIsLoadingMap(true);
            setMapRetryKey((k) => k + 1);
          }}
          style={styles.retryBtn}
          activeOpacity={0.8}
        >
          <RefreshCw size={14} color="#FFFFFF" />
          <Text style={styles.retryBtnText}>Retry Map</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <MapNativeErrorBoundary
      height={height}
      style={style}
      onRetry={() => {
        setMapError(false);
        setIsLoadingMap(true);
        setMapRetryKey((k) => k + 1);
      }}
    >
      <View style={[styles.container, { height }, style]}>
        <MapView
          key={mapRetryKey}
          style={StyleSheet.absoluteFillObject}
          mapStyle={mapStyleUrl}
          attributionEnabled={true}
          logoEnabled={false}
          compassEnabled={false}
          onDidFinishLoadingMap={() => setIsLoadingMap(false)}
          onDidFailLoadingMap={() => {
            setIsLoadingMap(false);
            setMapError(true);
          }}
        >
          <Camera
            ref={cameraRef}
            defaultSettings={{
              centerCoordinate: [center.longitude, center.latitude],
              zoomLevel: 13.5,
            }}
          />

          {hasLocationPermission && <UserLocation visible={true} />}

          {plannedRouteGeoJson && (
            <ShapeSource id="passengerPlannedRouteSource" shape={plannedRouteGeoJson}>
              <LineLayer
                id="passengerPlannedRouteLayer"
                style={{
                  lineColor: '#2563EB',
                  lineWidth: 4,
                  lineDasharray: [2, 1.5],
                  lineCap: 'round',
                  lineJoin: 'round',
                }}
              />
            </ShapeSource>
          )}

          {trailGeoJson && (
            <ShapeSource id="passengerGpsTrailSource" shape={trailGeoJson}>
              <LineLayer
                id="passengerGpsTrailLayer"
                style={{
                  lineColor: '#111111',
                  lineWidth: 4.5,
                  lineCap: 'round',
                  lineJoin: 'round',
                }}
              />
            </ShapeSource>
          )}

          {safePickupCoords && (
            <MarkerView coordinate={[safePickupCoords.longitude, safePickupCoords.latitude]}>
              <View style={[styles.pinBubble, { backgroundColor: '#15803D' }]}>
                <MapPin size={14} color="#FFFFFF" />
              </View>
            </MarkerView>
          )}

          {safeDestinationCoords && (
            <MarkerView coordinate={[safeDestinationCoords.longitude, safeDestinationCoords.latitude]}>
              <View style={[styles.pinBubble, { backgroundColor: '#B45309' }]}>
                <MapPin size={14} color="#FFFFFF" />
              </View>
            </MarkerView>
          )}

          {safeDriverCoords && (
            <MarkerView coordinate={[safeDriverCoords.longitude, safeDriverCoords.latitude]}>
              <View style={styles.driverPin}>
                <Car size={15} color="#FFFFFF" />
              </View>
            </MarkerView>
          )}
        </MapView>

        {isLoadingMap && (
          <View style={styles.loadingOverlay} pointerEvents="none">
            <ActivityIndicator size="small" color={theme.colors.primaryDark} />
          </View>
        )}

        <View style={styles.overlayTop}>
          <View style={[styles.badge, isOffline && styles.badgeOffline]}>
            {isOffline ? <WifiOff size={12} color="#B45309" /> : <View style={styles.liveDot} />}
            <Text style={[styles.badgeText, isOffline && styles.badgeTextOffline]}>
              {isOffline ? 'OFFLINE • LAST KNOWN GPS' : 'OPENFREEMAP • LIVE GPS'}
            </Text>
          </View>

          <TouchableOpacity onPress={handleRecenter} style={styles.recenterBtn} activeOpacity={0.8}>
            <Crosshair size={16} color={theme.colors.primaryDark} />
          </TouchableOpacity>
        </View>

        <View style={styles.attributionPill} pointerEvents="none">
          <Text style={styles.attributionText}>© OpenFreeMap • OpenStreetMap</Text>
        </View>
      </View>
    </MapNativeErrorBoundary>
  );
};

export const InteractiveMap = React.memo(InteractiveMapInner);

const styles = StyleSheet.create({
  container: {
    width: '100%',
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: '#E5E7EB',
  },
  errorBox: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
    gap: 8,
  },
  errorTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: theme.colors.text,
  },
  errorSubtitle: {
    fontSize: 12,
    color: theme.colors.textMuted,
    textAlign: 'center',
  },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: theme.colors.primaryDark,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    marginTop: 4,
  },
  retryBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  loadingOverlay: {
    position: 'absolute',
    bottom: 12,
    right: 12,
    backgroundColor: 'rgba(255,255,255,0.9)',
    padding: 6,
    borderRadius: 999,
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
