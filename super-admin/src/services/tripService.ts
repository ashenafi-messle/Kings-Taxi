import {
  LocationFreshness,
  PaginatedResult,
  Ride,
  RideFilterParams,
  RouteWaypoint,
} from '../types';
import { apiRequest } from './apiClient';
import { mockRides } from './mockData';
import { isValidCoordinate, toValidCoordinate } from '../utils/coordinates';

let ridesData: Ride[] = [...mockRides];

export function isValidCoord(lat: unknown, lon: unknown): boolean {
  return isValidCoordinate(lat, lon);
}

export function computeLiveLocationFreshness(
  updatedAtIso?: string | null,
  trackingQuality?: string | null,
  hasValidCoord: boolean = true
): LocationFreshness {
  if (!hasValidCoord || !updatedAtIso) return 'NO_GPS_YET';
  if (trackingQuality === 'INTERRUPTED') return 'UNAVAILABLE';
  const ts = Date.parse(updatedAtIso);
  if (!Number.isFinite(ts)) return 'NO_GPS_YET';
  const ageMs = Math.max(0, Date.now() - ts);
  if (ageMs <= 30_000) return 'LIVE';
  if (ageMs <= 120_000) return 'STALE';
  return 'UNAVAILABLE';
}

export function mapBackendLiveRide(dto: any): Ride {
  const latestSource =
    dto?.latestLocation ??
    dto?.location ??
    dto?.currentDriverLocation ??
    dto?.currentLocation ??
    dto;
  const latestCoord = toValidCoordinate(
    latestSource?.latitude ?? latestSource?.lat,
    latestSource?.longitude ?? latestSource?.lng ?? latestSource?.lon
  );
  const hasCoord = latestCoord !== null;
  const rawLat = latestCoord?.latitude;
  const rawLon = latestCoord?.longitude;
  const updatedAtIso =
    dto?.latestLocation?.updatedAt ||
    dto?.location?.updatedAt ||
    dto?.currentDriverLocation?.timestamp ||
    dto?.updatedAt ||
    null;

  const trail: RouteWaypoint[] = Array.isArray(dto?.trail)
    ? dto.trail
        .filter((pt: any) => isValidCoord(pt?.latitude, pt?.longitude))
        .slice(-120)
        .map((pt: any) => ({
          latitude: Number(pt.latitude),
          longitude: Number(pt.longitude),
          speedKmh: pt.speedKmh !== undefined ? Number(pt.speedKmh) : undefined,
          heading: pt.heading !== undefined && pt.heading !== null ? Number(pt.heading) : undefined,
          timestamp: pt.timestamp,
        }))
    : hasCoord
      ? [
          {
            latitude: Number(rawLat),
            longitude: Number(rawLon),
            speedKmh: dto?.latestLocation?.speedKmh ?? 0,
            heading: dto?.latestLocation?.heading ?? undefined,
            timestamp: updatedAtIso || dto?.startedAt || new Date().toISOString(),
          },
        ]
      : [];

  const startMs = dto?.startedAt ? Date.parse(dto.startedAt) : Date.now();
  const durationMinutes =
    dto?.durationSeconds !== undefined
      ? Math.max(0, Math.round(Number(dto.durationSeconds) / 60))
      : Math.max(0, Math.round((Date.now() - startMs) / 60000));

  const distanceKm = Number(((Number(dto?.distanceMeters) || 0) / 1000).toFixed(2));
  const freshness =
    dto?.locationFreshness ||
    computeLiveLocationFreshness(updatedAtIso, dto?.trackingQuality, hasCoord);

  return {
    id: dto.rideId || dto.id,
    rideReference: dto.bookingReference || dto.rideId || 'KT-LIVE',
    passengerId: dto.passenger?.id || '',
    passengerName: dto.passenger?.fullName || 'Kings Taxi Passenger',
    passengerPhone: dto.passenger?.phone || '',
    driverId: dto.driver?.id || '',
    driverName: dto.driver?.fullName || 'Assigned Driver',
    driverPhone: dto.driver?.phone || '',
    driverAvatar: dto.driver?.profileImage || undefined,
    driverRating: Number(dto.driver?.rating ?? 5.0),
    vehicleId: dto.vehicle?.id || '',
    vehiclePlate: dto.vehicle?.plateNumber || 'Pending Plate',
    vehicleModel:
      [dto.vehicle?.make, dto.vehicle?.vehicleModel].filter(Boolean).join(' ') || 'Taxi',
    vehicleColor: dto.vehicle?.vehicleColor || '',
    vehicleCategory: dto.vehicle?.vehicleType || 'STANDARD_SEDAN',
    subcityName: dto.subcity?.name || undefined,
    pickupLocation: (() => {
      const coord = toValidCoordinate(dto.pickup?.latitude, dto.pickup?.longitude);
      return {
        title: dto.pickup?.title || 'Pickup Point',
        address: dto.pickup?.title || 'Pickup Point',
        latitude: coord?.latitude ?? null,
        longitude: coord?.longitude ?? null,
      };
    })(),
    destinationLocation: (() => {
      const coord = toValidCoordinate(dto.destination?.latitude, dto.destination?.longitude);
      return {
        title: dto.destination?.title || 'Destination',
        address: dto.destination?.title || 'Destination',
        latitude: coord?.latitude ?? null,
        longitude: coord?.longitude ?? null,
      };
    })(),
    currentDriverLocation: hasCoord
      ? {
          latitude: Number(rawLat),
          longitude: Number(rawLon),
          timestamp: updatedAtIso || undefined,
        }
      : null,
    recordedRoute: trail,
    startTime: dto.startedAt || dto.createdAt || new Date().toISOString(),
    durationMinutes,
    distanceKm,
    estimatedFareETB: Number(dto.estimatedFare ?? 0),
    finalFareETB: Number(dto.estimatedFare ?? 0),
    paymentMethod: 'CASH',
    paymentStatus: 'PENDING',
    status: 'IN_PROGRESS',
    statusLabel: 'In Progress',
    lastGpsUpdate: updatedAtIso,
    locationFreshness: freshness,
    trackingQuality: dto.trackingQuality || 'GOOD',
    stateVersion: Number(dto.stateVersion || Date.now()),
    currentSpeedKmh:
      dto?.latestLocation?.speedKmh !== undefined && dto?.latestLocation?.speedKmh !== null
        ? Number(dto.latestLocation.speedKmh)
        : 0,
    isDemonstrationData: false,
    createdAt: dto.createdAt || dto.startedAt || new Date().toISOString(),
    updatedAt: dto.updatedAt || dto.startedAt || new Date().toISOString(),
  };
}

export class TripService {
  /**
   * Retrieves active live rides from the authoritative backend snapshot endpoint.
   */
  static async getLiveRides(params: {
    page?: number;
    limit?: number;
    subcityId?: string;
  } = {}): Promise<{ rides: Ride[]; syncedAt: string; total: number }> {
    const query = new URLSearchParams();
    if (params.page) query.set('page', String(params.page));
    if (params.limit) query.set('limit', String(params.limit));
    if (params.subcityId) query.set('subcityId', params.subcityId);
    const qs = query.toString();

    const res = await apiRequest<{
      rides: any[];
      pagination?: { total?: number };
      syncedAt?: string;
    }>(`/admin/live-rides${qs ? `?${qs}` : ''}`);

    if (!res.success || !res.data) {
      throw new Error(res.error || 'Failed to retrieve active live rides');
    }

    const rides = Array.isArray(res.data.rides)
      ? res.data.rides.map(mapBackendLiveRide)
      : [];

    return {
      rides,
      syncedAt: res.data.syncedAt || new Date().toISOString(),
      total: Number(res.data.pagination?.total ?? rides.length),
    };
  }

  /**
   * Legacy mock helper retained only for non-live pages if referenced.
   */
  static async getActiveRides(): Promise<Ride[]> {
    const result = await TripService.getLiveRides();
    return result.rides;
  }

  /**
   * Retrieves completed or cancelled historical rides.
   */
  static async getRideHistory(params: RideFilterParams = {}): Promise<PaginatedResult<Ride>> {
    const query = new URLSearchParams();
    if (params.search) query.set('search', params.search);
    if (params.status) query.set('status', params.status === 'COMPLETED' ? 'TRIP_COMPLETED' : params.status);
    if (params.driverId) query.set('driverId', params.driverId);
    if (params.passengerId) query.set('passengerId', params.passengerId);
    if (params.city) query.set('subcityId', params.city);
    if (params.startDate) query.set('fromDate', params.startDate);
    if (params.endDate) query.set('toDate', params.endDate);
    query.set('page', String(params.page || 1));
    query.set('limit', String(params.limit || 25));
    query.set('sortBy', 'createdAt');
    query.set('sortOrder', 'desc');

    const res = await apiRequest<{
      rides: Ride[];
      pagination: { page: number; limit: number; total: number; totalPages: number };
    }>(`/admin/rides/history?${query.toString()}`);
    if (!res.success || !res.data) {
      throw new Error(res.error || 'Unable to retrieve ride history');
    }

    return {
      items: res.data.rides,
      total: res.data.pagination.total,
      page: res.data.pagination.page,
      limit: res.data.pagination.limit,
      totalPages: res.data.pagination.totalPages,
    };
  }

  static async getRideById(id: string): Promise<Ride | null> {
    const res = await apiRequest<Ride>(`/admin/rides/history/${encodeURIComponent(id)}`);
    if (!res.success) {
      if (res.error === 'Historical ride record not found') return null;
      throw new Error(res.error || 'Unable to retrieve ride history detail');
    }
    return res.data || null;
  }

  /**
   * Simulates a live location step for a given active ride (demonstration data)
   */
  static simulateLocationStep(rideId: string): Ride | null {
    const ride = ridesData.find((r) => r.id === rideId);
    if (!ride || ride.status !== 'IN_PROGRESS' || !ride.currentDriverLocation) return null;
    if (
      ride.currentDriverLocation.latitude === null ||
      ride.currentDriverLocation.longitude === null
    ) return null;

    // Jitter coordinates along Gondar street grid
    const deltaLat = (Math.random() - 0.48) * 0.0006;
    const deltaLng = (Math.random() - 0.48) * 0.0006;

    const newLat = Number((ride.currentDriverLocation.latitude + deltaLat).toFixed(6));
    const newLng = Number((ride.currentDriverLocation.longitude + deltaLng).toFixed(6));

    ride.currentDriverLocation = {
      latitude: newLat,
      longitude: newLng,
      timestamp: new Date().toISOString(),
    };

    ride.recordedRoute.push({
      latitude: newLat,
      longitude: newLng,
      speedKmh: Math.floor(30 + Math.random() * 25),
      timestamp: new Date().toISOString(),
    });

    ride.lastGpsUpdate = new Date().toISOString();
    return { ...ride };
  }
}
