import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('react-native', () => ({
  Platform: { OS: 'android' },
  NativeModules: {},
}));

vi.mock('expo-modules-core', () => ({
  Platform: { OS: 'android' },
  EventEmitter: class {},
  NativeModulesProxy: {},
  requireNativeModule: vi.fn(() => ({})),
  requireOptionalNativeModule: vi.fn(() => null),
}));

vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn().mockResolvedValue(null),
  setItemAsync: vi.fn().mockResolvedValue(undefined),
  deleteItemAsync: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('expo-constants', () => ({
  default: { expoConfig: { extra: {} } },
}));

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn().mockResolvedValue(null),
    setItem: vi.fn().mockResolvedValue(undefined),
    removeItem: vi.fn().mockResolvedValue(undefined),
  },
}));

vi.mock('../utils/secureStorage', () => ({
  secureStorage: {
    getItem: vi.fn().mockResolvedValue(null),
    setItem: vi.fn().mockResolvedValue(undefined),
    removeItem: vi.fn().mockResolvedValue(undefined),
  },
}));

import { RideService } from '../services/ride.service';
import { useRideStore } from '../stores/ride.store';

describe('Passenger Trip Synchronization & Status Mapping', () => {
  beforeEach(() => {
    useRideStore.getState().resetRide();
  });

  it('maps backend RideRequestDto status (TRIP_STARTED, TRIP_COMPLETED, DRIVER_ASSIGNED) accurately', () => {
    const started = RideService.mapBackendRideRequest({
      id: 'ride-1',
      bookingReference: 'KT-100',
      status: 'TRIP_STARTED',
      driverId: 'drv-1',
      driverName: 'Abebe Kebede',
      driverRating: 4.9,
      vehicle: { make: 'Toyota', model: 'Corolla', plateNumber: '3-A12345', color: 'White' },
      startedAt: '2026-11-29T15:00:00.000Z',
    });

    expect(started.status).toBe('TRIP_STARTED');
    expect(started.driver?.name).toBe('Abebe Kebede');
    expect(started.driver?.vehiclePlate).toBe('3-A12345');
    expect(started.startedAt).toBe('2026-11-29T15:00:00.000Z');

    const approved = RideService.mapBackendRideRequest({
      id: 'ride-1',
      status: 'DRIVER_ASSIGNED',
    });
    expect(approved.status).toBe('DRIVER_APPROVED');

    const completed = RideService.mapBackendRideRequest({
      id: 'ride-1',
      status: 'TRIP_COMPLETED',
    });
    expect(completed.status).toBe('TRIP_COMPLETED');
  });

  it('transitions passenger from WAITING_FOR_DRIVER to TRIP_STARTED on socket event and does not regress on stale sync', () => {
    useRideStore.setState({
      currentRide: {
        id: 'ride-sync-1',
        status: 'WAITING_FOR_DRIVER',
        pickup: { id: 'p1', title: 'Maraki', address: 'Maraki', coordinates: { latitude: 12.6074, longitude: 37.4589 }, city: 'Gondar' },
        destination: { id: 'd1', title: 'Fasil Ghebbi', address: 'Fasil Ghebbi', coordinates: { latitude: 12.615, longitude: 37.469 }, city: 'Gondar' },
        vehicleCategory: 'comfort',
        distanceKm: 0,
        estimatedDurationMins: 0,
        createdAt: '2026-11-29T14:55:00.000Z',
      },
    });

    useRideStore.getState().applyTripStarted({
      rideId: 'ride-sync-1',
      startedAt: '2026-11-29T15:00:00.000Z',
      latestLocation: { latitude: 12.608, longitude: 37.46 },
    });

    expect(useRideStore.getState().currentRide?.status).toBe('TRIP_STARTED');
    expect(useRideStore.getState().activeTracking?.lastLatitude).toBe(12.608);

    // Stale sync payload with DRIVER_ASSIGNED must NOT regress TRIP_STARTED
    useRideStore.getState().applyTripTrackingSync({
      rideId: 'ride-sync-1',
      status: 'DRIVER_ASSIGNED',
      distanceMeters: 150,
      durationSeconds: 30,
    });

    expect(useRideStore.getState().currentRide?.status).toBe('TRIP_STARTED');

    // Live GPS update updates trail and distance
    useRideStore.getState().applyTripLocationUpdate({
      rideId: 'ride-sync-1',
      latitude: 12.6095,
      longitude: 37.4615,
      distanceMeters: 320,
      durationSeconds: 50,
    });

    expect(useRideStore.getState().journeyDistanceMeters).toBe(320);
    expect(useRideStore.getState().tripTrail).toHaveLength(2);

    // Trip completion transitions to TRIP_COMPLETED
    useRideStore.getState().applyTripCompleted({
      rideId: 'ride-sync-1',
      distanceMeters: 1400,
      durationSeconds: 240,
      fareBreakdown: { totalFare: 220, distanceKm: 1.4, durationMinutes: 4 },
    });

    expect(useRideStore.getState().currentRide?.status).toBe('TRIP_COMPLETED');
    expect(useRideStore.getState().currentRide?.finalPrice).toBe(220);
  });

  it('rejects invalid or NaN GPS coordinates without corrupting tripTrail or activeTracking', () => {
    useRideStore.setState({
      currentRide: {
        id: 'ride-gps-guard',
        status: 'TRIP_STARTED',
        pickup: { id: 'p1', title: 'Maraki', address: 'Maraki', coordinates: { latitude: 12.6074, longitude: 37.4589 }, city: 'Gondar' },
        destination: { id: 'd1', title: 'Fasil Ghebbi', address: 'Fasil Ghebbi', coordinates: { latitude: 12.615, longitude: 37.469 }, city: 'Gondar' },
        vehicleCategory: 'comfort',
        distanceKm: 0,
        estimatedDurationMins: 0,
        createdAt: '2026-11-29T14:55:00.000Z',
      },
      tripTrail: [],
      activeTracking: null,
    });

    useRideStore.getState().applyTripLocationUpdate({
      rideId: 'ride-gps-guard',
      latitude: Number.NaN,
      longitude: 37.46,
    });
    useRideStore.getState().applyTripLocationUpdate({
      rideId: 'ride-gps-guard',
      latitude: 0,
      longitude: 0,
    });

    expect(useRideStore.getState().tripTrail).toHaveLength(0);
    expect(useRideStore.getState().activeTracking).toBeNull();

    useRideStore.getState().applyTripLocationUpdate({
      rideId: 'ride-gps-guard',
      latitude: 12.61,
      longitude: 37.462,
      distanceMeters: 250,
    });

    expect(useRideStore.getState().tripTrail).toHaveLength(1);
    expect(useRideStore.getState().activeTracking?.lastLatitude).toBe(12.61);
  });

  it('keeps Android release config, MapLibre error boundary, and active ride error recovery intact', () => {
    const fs = require('fs');
    const path = require('path');

    const appJson = JSON.parse(
      fs.readFileSync(path.resolve(__dirname, '../../app.json'), 'utf8')
    );
    const buildProps = appJson.expo.plugins.find(
      (p: any) => Array.isArray(p) && p[0] === 'expo-build-properties'
    );
    expect(buildProps[1].android.enableProguardInReleaseBuilds).toBe(false);
    expect(buildProps[1].android.enableShrinkResourcesInReleaseBuilds).toBe(false);
    expect(buildProps[1].android.extraProguardRules).toContain('org.maplibre.**');

    const mapNativeSrc = fs.readFileSync(
      path.resolve(__dirname, '../components/InteractiveMap.native.tsx'),
      'utf8'
    );
    expect(mapNativeSrc).toContain('MapNativeErrorBoundary');
    expect(mapNativeSrc).toContain('isValidMapCoordinate');
    expect(mapNativeSrc).toContain('hasLocationPermission && <UserLocation');

    const activeSrc = fs.readFileSync(
      path.resolve(__dirname, '../../app/rides/active.tsx'),
      'utf8'
    );
    expect(activeSrc).toContain('isTripActiveStage');
    expect(activeSrc).toContain("status === 'IN_PROGRESS'");
    expect(activeSrc).toContain('ErrorBoundary');
  });
});
