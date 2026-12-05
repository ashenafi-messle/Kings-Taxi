import { LocationFreshness, Ride } from '../types';
import {
  computeLiveLocationFreshness,
  isValidCoord,
  mapBackendLiveRide,
} from './tripService';
import { toValidCoordinate } from '../utils/coordinates';

export function upsertLiveRideFromStartEvent(prev: Ride[], payload: any): Ride[] {
  const rideId = payload?.rideId || payload?.id;
  if (!rideId) return prev;

  const mapped = mapBackendLiveRide(payload);
  const idx = prev.findIndex((r) => r.id === rideId);
  if (idx === -1) {
    return [mapped, ...prev];
  }

  const existing = prev[idx];
  const incomingVersion = Number(mapped.stateVersion || 0);
  const existingVersion = Number(existing.stateVersion || 0);
  if (existingVersion > incomingVersion) {
    return prev;
  }

  const next = [...prev];
  next[idx] = {
    ...existing,
    ...mapped,
    recordedRoute:
      mapped.recordedRoute.length > 0 ? mapped.recordedRoute : existing.recordedRoute,
  };
  return next;
}

export function applyLiveRideLocationUpdate(prev: Ride[], payload: any): Ride[] {
  const rideId = payload?.rideId;
  const coord = toValidCoordinate(
    payload?.latitude ?? payload?.lat ?? payload?.location?.latitude,
    payload?.longitude ?? payload?.lng ?? payload?.lon ?? payload?.location?.longitude
  );
  if (!rideId || !coord) {
    return prev;
  }

  const idx = prev.findIndex((r) => r.id === rideId);
  if (idx === -1) {
    return prev;
  }

  const existing = prev[idx];
  const incomingTs = payload?.updatedAt ? Date.parse(payload.updatedAt) : Date.now();
  const existingTs = existing.lastGpsUpdate ? Date.parse(existing.lastGpsUpdate) : 0;

  if (Number.isFinite(incomingTs) && Number.isFinite(existingTs) && incomingTs < existingTs) {
    return prev;
  }

  const lat = coord.latitude;
  const lon = coord.longitude;
  const updatedAtIso = payload?.updatedAt || new Date().toISOString();
  const speedKmh =
    payload?.speedKmh !== undefined && payload?.speedKmh !== null
      ? Number(payload.speedKmh)
      : existing.currentSpeedKmh ?? 0;

  const prevTrail = existing.recordedRoute || [];
  const lastPt = prevTrail[prevTrail.length - 1];
  const samePoint = lastPt && lastPt.latitude === lat && lastPt.longitude === lon;
  const nextTrail = samePoint
    ? prevTrail
    : [
        ...prevTrail.slice(-119),
        {
          latitude: lat,
          longitude: lon,
          speedKmh,
          heading:
            payload?.heading !== undefined && payload?.heading !== null
              ? Number(payload.heading)
              : undefined,
          timestamp: updatedAtIso,
        },
      ];

  const trackingQuality = payload?.trackingQuality || existing.trackingQuality || 'GOOD';
  const freshness = computeLiveLocationFreshness(updatedAtIso, trackingQuality, true);

  const next = [...prev];
  next[idx] = {
    ...existing,
    currentDriverLocation: {
      latitude: lat,
      longitude: lon,
      timestamp: updatedAtIso,
    },
    recordedRoute: nextTrail,
    lastGpsUpdate: updatedAtIso,
    locationFreshness: freshness,
    trackingQuality,
    currentSpeedKmh: speedKmh,
    distanceKm:
      payload?.distanceMeters !== undefined
        ? Number((Number(payload.distanceMeters) / 1000).toFixed(2))
        : existing.distanceKm,
    durationMinutes:
      payload?.durationSeconds !== undefined
        ? Math.max(0, Math.round(Number(payload.durationSeconds) / 60))
        : existing.durationMinutes,
    stateVersion: Number(payload?.stateVersion || Date.now()),
  };
  return next;
}

export function removeTerminalLiveRide(prev: Ride[], payload: any): Ride[] {
  const rideId = payload?.rideId || payload?.id;
  if (!rideId) return prev;
  return prev.filter((r) => r.id !== rideId);
}

export function reconcileLiveRidesSnapshot(
  snapshotRides: Ride[],
  currentRides: Ride[],
  terminalRideIds: Set<string>
): Ride[] {
  const byId = new Map<string, Ride>();

  for (const r of snapshotRides) {
    if (!terminalRideIds.has(r.id)) {
      byId.set(r.id, r);
    }
  }

  for (const local of currentRides) {
    if (terminalRideIds.has(local.id)) continue;
    const snap = byId.get(local.id);
    if (!snap) continue;
    const localVer = Number(local.stateVersion || 0);
    const snapVer = Number(snap.stateVersion || 0);
    if (localVer > snapVer) {
      byId.set(local.id, {
        ...snap,
        currentDriverLocation: local.currentDriverLocation || snap.currentDriverLocation,
        lastGpsUpdate: local.lastGpsUpdate || snap.lastGpsUpdate,
        locationFreshness: local.locationFreshness || snap.locationFreshness,
        recordedRoute:
          local.recordedRoute.length >= snap.recordedRoute.length
            ? local.recordedRoute
            : snap.recordedRoute,
        currentSpeedKmh: local.currentSpeedKmh ?? snap.currentSpeedKmh,
        distanceKm: Math.max(local.distanceKm, snap.distanceKm),
        durationMinutes: Math.max(local.durationMinutes, snap.durationMinutes),
        stateVersion: localVer,
      });
    }
  }

  return Array.from(byId.values());
}

export function getFreshnessBadgeMeta(freshness?: LocationFreshness): {
  label: string;
  bg: string;
  color: string;
} {
  switch (freshness) {
    case 'LIVE':
      return { label: 'Live GPS', bg: '#EAF7EE', color: '#15803D' };
    case 'STALE':
      return { label: 'Delayed GPS', bg: '#FEF3C7', color: '#B45309' };
    case 'UNAVAILABLE':
      return { label: 'Signal Lost', bg: '#FEE2E2', color: '#B91C1C' };
    case 'NO_GPS_YET':
    default:
      return { label: 'Waiting for GPS', bg: '#F2E9D5', color: '#77736A' };
  }
}
