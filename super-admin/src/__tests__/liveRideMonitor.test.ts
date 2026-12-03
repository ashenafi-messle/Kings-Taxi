import { describe, expect, it, vi } from 'vitest';
import {
  applyLiveRideLocationUpdate,
  getFreshnessBadgeMeta,
  reconcileLiveRidesSnapshot,
  removeTerminalLiveRide,
  upsertLiveRideFromStartEvent,
} from '../services/liveRideState';
import { mapBackendLiveRide } from '../services/tripService';
import { isValidCoordinate, normalizeMapLocation, safelyFlyTo, toValidCoordinate } from '../utils/coordinates';

describe('Leaflet coordinate validation', () => {
  it('does not call flyTo for missing, malformed, or invalid zoom targets', () => {
    const flyTo = vi.fn();
    const map = { flyTo, getSize: () => ({ x: 800, y: 600 }) };

    expect(safelyFlyTo(map, 'ride-missing', null, 14)).toBe(false);
    expect(safelyFlyTo(map, 'ride-invalid', { latitude: Number.NaN, longitude: 37 }, 14)).toBe(false);
    expect(safelyFlyTo(map, 'ride-bad-zoom', { latitude: 12, longitude: 37 }, Number.NaN)).toBe(false);
    expect(safelyFlyTo(map, 'ride-missing-zoom', { latitude: 12, longitude: 37 }, null)).toBe(false);
    expect(safelyFlyTo(map, 'ride-empty-zoom', { latitude: 12, longitude: 37 }, ' ')).toBe(false);
    expect(safelyFlyTo(map, 'ride-nonnumeric-zoom', { latitude: 12, longitude: 37 }, true)).toBe(false);
    expect(flyTo).not.toHaveBeenCalled();

    expect(safelyFlyTo(map, 'ride-valid', { latitude: 12.6074, longitude: 37.4589 }, 14)).toBe(true);
    expect(flyTo).toHaveBeenCalledWith([12.6074, 37.4589], 14, { duration: 0.55 });
  });

  it('does not fly on a zero-sized hidden map even when target GPS is valid', () => {
    const flyTo = vi.fn();
    const map = { flyTo, getSize: () => ({ x: 0, y: 0 }) };

    expect(safelyFlyTo(map, 'ride-hidden-map', { latitude: 12.6074, longitude: 37.4589 }, 14)).toBe(false);
    expect(flyTo).not.toHaveBeenCalled();
  });

  it('accepts valid coordinates and rejects malformed or out-of-range values', () => {
    expect(isValidCoordinate(12.6074, 37.4589)).toBe(true);
    expect(isValidCoordinate('12.6074', '37.4589')).toBe(true);
    expect(isValidCoordinate(0, 0)).toBe(true);
    expect(isValidCoordinate(0, 37)).toBe(true);
    expect(isValidCoordinate(12, 0)).toBe(true);

    expect(isValidCoordinate(null, 37)).toBe(false);
    expect(isValidCoordinate(12, undefined)).toBe(false);
    expect(isValidCoordinate('', '')).toBe(false);
    expect(isValidCoordinate(Number.NaN, 37)).toBe(false);
    expect(isValidCoordinate(12, Number.POSITIVE_INFINITY)).toBe(false);
    expect(isValidCoordinate(-91, 37)).toBe(false);
    expect(isValidCoordinate(12, 181)).toBe(false);
    expect(toValidCoordinate('invalid', 37)).toBeNull();
    expect(normalizeMapLocation({ location: { latitude: 12.1, longitude: 37.2 } })).toEqual({
      latitude: 12.1,
      longitude: 37.2,
    });
    expect(normalizeMapLocation({ lat: '12.1', lng: '37.2' })).toEqual({
      latitude: 12.1,
      longitude: 37.2,
    });
  });
});

describe('Super Admin Live Ride Monitor State & Reconciliation', () => {
  it('adds newly started ride, updates independent GPS markers, and removes completed/cancelled rides', () => {
    const ride1Payload = {
      rideId: 'ride-1',
      bookingReference: 'KT-101',
      startedAt: new Date().toISOString(),
      driver: { id: 'drv-1', fullName: 'Dawit', phone: '0911', rating: 4.9 },
      passenger: { id: 'pas-1', fullName: 'Selam', phone: '0922' },
      vehicle: { id: 'veh-1', plateNumber: '3-A12345', make: 'Toyota', vehicleModel: 'Corolla' },
      pickup: { title: 'Maraki', latitude: 12.6074, longitude: 37.4589 },
      destination: { title: 'Fasil', latitude: 12.608, longitude: 37.469 },
      latestLocation: null,
      stateVersion: 1000,
    };

    const ride2Payload = {
      ...ride1Payload,
      rideId: 'ride-2',
      bookingReference: 'KT-102',
      driver: { id: 'drv-2', fullName: 'Abebe', phone: '0933', rating: 4.8 },
      latestLocation: {
        latitude: 12.535,
        longitude: 37.435,
        updatedAt: new Date().toISOString(),
      },
      stateVersion: 1000,
    };

    let state = upsertLiveRideFromStartEvent([], ride1Payload);
    state = upsertLiveRideFromStartEvent(state, ride2Payload);

    expect(state).toHaveLength(2);
    const r1 = state.find((r) => r.id === 'ride-1')!;
    const r2 = state.find((r) => r.id === 'ride-2')!;
    expect(r1.currentDriverLocation).toBeNull();
    expect(r1.locationFreshness).toBe('NO_GPS_YET');
    expect(r2.currentDriverLocation?.latitude).toBe(12.535);
    expect(r2.locationFreshness).toBe('LIVE');

    // GPS update moves ride-1 without affecting ride-2
    const nowIso = new Date().toISOString();
    state = applyLiveRideLocationUpdate(state, {
      rideId: 'ride-1',
      latitude: 12.6095,
      longitude: 37.461,
      speedKmh: 36,
      distanceMeters: 420,
      updatedAt: nowIso,
      stateVersion: 2000,
    });

    const updated1 = state.find((r) => r.id === 'ride-1')!;
    const unchanged2 = state.find((r) => r.id === 'ride-2')!;
    expect(updated1.currentDriverLocation?.latitude).toBe(12.6095);
    expect(updated1.currentSpeedKmh).toBe(36);
    expect(updated1.locationFreshness).toBe('LIVE');
    expect(unchanged2.currentDriverLocation?.latitude).toBe(12.535);

    // Invalid coordinates are ignored
    state = applyLiveRideLocationUpdate(state, {
      rideId: 'ride-1',
      latitude: Number.NaN,
      longitude: 37.46,
    });
    expect(state.find((r) => r.id === 'ride-1')?.currentDriverLocation?.latitude).toBe(12.6095);

    // Completion removes ride-1, leaving ride-2
    state = removeTerminalLiveRide(state, { rideId: 'ride-1' });
    expect(state).toHaveLength(1);
    expect(state[0].id).toBe('ride-2');

    // Cancellation removes ride-2
    state = removeTerminalLiveRide(state, { rideId: 'ride-2' });
    expect(state).toHaveLength(0);
  });

  it('reconciles snapshot with newer socket state and excludes terminal rides', () => {
    const snapRide = mapBackendLiveRide({
      rideId: 'ride-1',
      bookingReference: 'KT-101',
      latestLocation: { latitude: 12.607, longitude: 37.458, updatedAt: '2026-12-03T10:00:00.000Z' },
      stateVersion: 1000,
    });
    const completedInSnap = mapBackendLiveRide({
      rideId: 'ride-done',
      bookingReference: 'KT-999',
      stateVersion: 1000,
    });

    const newerLocal = {
      ...snapRide,
      currentDriverLocation: { latitude: 12.612, longitude: 37.465, timestamp: '2026-12-03T10:01:00.000Z' },
      lastGpsUpdate: '2026-12-03T10:01:00.000Z',
      stateVersion: 5000,
    };

    const reconciled = reconcileLiveRidesSnapshot(
      [snapRide, completedInSnap],
      [newerLocal],
      new Set(['ride-done'])
    );

    expect(reconciled).toHaveLength(1);
    expect(reconciled[0].id).toBe('ride-1');
    expect(reconciled[0].currentDriverLocation?.latitude).toBe(12.612);
  });

  it('maps location freshness badges accurately', () => {
    expect(getFreshnessBadgeMeta('LIVE').label).toBe('Live GPS');
    expect(getFreshnessBadgeMeta('STALE').label).toBe('Delayed GPS');
    expect(getFreshnessBadgeMeta('UNAVAILABLE').label).toBe('Signal Lost');
    expect(getFreshnessBadgeMeta('NO_GPS_YET').label).toBe('Waiting for GPS');
  });
});
