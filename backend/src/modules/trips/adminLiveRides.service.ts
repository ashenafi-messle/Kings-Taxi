import { ActorType, BookingStatus, LocationValidationStatus } from '@prisma/client';
import { prisma } from '../../core/database/prisma';
import { auditService } from '../../core/audit/audit.service';
import { fareService } from '../fares/fare.service';

export type LocationFreshness = 'LIVE' | 'STALE' | 'UNAVAILABLE' | 'NO_GPS_YET';

export interface LiveRideSnapshotQuery {
  page?: number;
  limit?: number;
  subcityId?: string;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LIVE_THRESHOLD_MS = 30_000;
const STALE_THRESHOLD_MS = 120_000;

export function isValidGpsCoordinate(lat: unknown, lon: unknown): boolean {
  const latNum = Number(lat);
  const lonNum = Number(lon);
  return (
    lat !== null &&
    lat !== undefined &&
    lon !== null &&
    lon !== undefined &&
    Number.isFinite(latNum) &&
    Number.isFinite(lonNum) &&
    latNum >= -90 &&
    latNum <= 90 &&
    lonNum >= -180 &&
    lonNum <= 180 &&
    !(latNum === 0 && lonNum === 0)
  );
}

export function computeLocationFreshness(
  updatedAtIso: string | null | undefined,
  trackingQuality?: string | null,
  hasValidCoord: boolean = true
): LocationFreshness {
  if (!hasValidCoord || !updatedAtIso) {
    return 'NO_GPS_YET';
  }
  if (trackingQuality === 'INTERRUPTED') {
    return 'UNAVAILABLE';
  }
  const ts = Date.parse(updatedAtIso);
  if (!Number.isFinite(ts)) {
    return 'NO_GPS_YET';
  }
  const ageMs = Math.max(0, Date.now() - ts);
  if (ageMs <= LIVE_THRESHOLD_MS) return 'LIVE';
  if (ageMs <= STALE_THRESHOLD_MS) return 'STALE';
  return 'UNAVAILABLE';
}

export class AdminLiveRidesService {
  async getLiveRidesSnapshot(
    query: LiveRideSnapshotQuery,
    adminContext?: { actorId?: string; ipAddress?: string; userAgent?: string }
  ) {
    const page = Math.max(1, Math.floor(Number(query.page) || 1));
    const limit = Math.min(200, Math.max(1, Math.floor(Number(query.limit) || 100)));
    const skip = (page - 1) * limit;

    const where: Record<string, any> = {
      bookingStatus: BookingStatus.TRIP_STARTED,
    };
    if (query.subcityId && UUID_REGEX.test(query.subcityId)) {
      where.subcityId = query.subcityId;
    }

    const [total, bookings] = await Promise.all([
      prisma.booking.count({ where }),
      prisma.booking.findMany({
        where,
        skip,
        take: limit,
        orderBy: [{ startedAt: 'desc' }, { createdAt: 'desc' }],
        select: {
          id: true,
          bookingReference: true,
          bookingStatus: true,
          pickupLocation: true,
          pickupLatitude: true,
          pickupLongitude: true,
          destinationLocation: true,
          destinationLatitude: true,
          destinationLongitude: true,
          estimatedDistanceMeters: true,
          estimatedDurationSeconds: true,
          estimatedFare: true,
          currency: true,
          passengerContactPhone: true,
          startedAt: true,
          createdAt: true,
          updatedAt: true,
          subcity: {
            select: { id: true, name: true, slug: true },
          },
          driver: {
            select: {
              id: true,
              fullName: true,
              phoneNumber: true,
              profileImage: true,
              rating: true,
              currentLatitude: true,
              currentLongitude: true,
              lastLocationUpdate: true,
            },
          },
          passenger: {
            select: {
              id: true,
              fullName: true,
              phoneNumber: true,
            },
          },
          vehicle: {
            select: {
              id: true,
              plateNumber: true,
              make: true,
              vehicleModel: true,
              vehicleColor: true,
              vehicleType: true,
            },
          },
          trackingSession: {
            select: {
              id: true,
              status: true,
              trackingQuality: true,
              officialDistanceMeters: true,
              lastLatitude: true,
              lastLongitude: true,
              lastValidLocationAt: true,
              startedAt: true,
            },
          },
          trip: {
            select: {
              id: true,
              tripStatus: true,
              startedAt: true,
              startLatitude: true,
              startLongitude: true,
            },
          },
          fareSnapshot: {
            select: {
              baseFare: true,
              perKilometreRate: true,
              perMinuteRate: true,
              minimumFare: true,
              currency: true,
            },
          },
        },
      }),
    ]);

    const sessionIds = bookings
      .map((b) => b.trackingSession?.id)
      .filter((id): id is string => Boolean(id));

    const trailBySession = new Map<
      string,
      Array<{ latitude: number; longitude: number; speedKmh?: number; heading?: number; timestamp: string }>
    >();

    if (sessionIds.length > 0) {
      const samples = await prisma.tripLocationSample.findMany({
        where: {
          trackingSessionId: { in: sessionIds },
          validationStatus: LocationValidationStatus.VALID,
        },
        orderBy: [{ trackingSessionId: 'asc' }, { sequenceNumber: 'desc' }],
        take: Math.min(sessionIds.length * 30, 1500),
        select: {
          trackingSessionId: true,
          latitude: true,
          longitude: true,
          speed: true,
          heading: true,
          deviceTimestamp: true,
        },
      });

      for (const s of samples) {
        if (!isValidGpsCoordinate(s.latitude, s.longitude)) continue;
        const arr = trailBySession.get(s.trackingSessionId) || [];
        if (arr.length < 30) {
          arr.push({
            latitude: s.latitude,
            longitude: s.longitude,
            speedKmh: s.speed !== null && s.speed !== undefined ? Math.round(s.speed * 3.6) : undefined,
            heading: s.heading !== null && s.heading !== undefined ? s.heading : undefined,
            timestamp: s.deviceTimestamp.toISOString(),
          });
          trailBySession.set(s.trackingSessionId, arr);
        }
      }
      for (const [sid, arr] of trailBySession.entries()) {
        trailBySession.set(sid, arr.reverse());
      }
    }

    const nowMs = Date.now();
    const items = bookings.map((b) => {
      const session = b.trackingSession;
      const startTime = b.startedAt || session?.startedAt || b.createdAt;
      const durationSeconds = Math.max(0, Math.round((nowMs - startTime.getTime()) / 1000));
      const distanceMeters = session?.officialDistanceMeters ?? 0;

      const hasSessionCoord = isValidGpsCoordinate(session?.lastLatitude, session?.lastLongitude);
      const hasDriverCoord = isValidGpsCoordinate(b.driver?.currentLatitude, b.driver?.currentLongitude);
      const lat = hasSessionCoord
        ? Number(session!.lastLatitude)
        : hasDriverCoord
          ? Number(b.driver!.currentLatitude)
          : null;
      const lon = hasSessionCoord
        ? Number(session!.lastLongitude)
        : hasDriverCoord
          ? Number(b.driver!.currentLongitude)
          : null;

      const updatedAtIso =
        session?.lastValidLocationAt?.toISOString() ||
        b.driver?.lastLocationUpdate?.toISOString() ||
        null;

      const hasValidCoord = lat !== null && lon !== null;
      const freshness = computeLocationFreshness(updatedAtIso, session?.trackingQuality, hasValidCoord);

      const fareBreakdown = b.fareSnapshot
        ? fareService.computeFare(
            {
              baseFare: Number(b.fareSnapshot.baseFare),
              perKilometreRate: Number(b.fareSnapshot.perKilometreRate),
              perMinuteRate: Number(b.fareSnapshot.perMinuteRate),
              minimumFare: Number(b.fareSnapshot.minimumFare),
              currency: b.fareSnapshot.currency,
            },
            distanceMeters,
            durationSeconds
          )
        : null;

      const trail = session?.id ? trailBySession.get(session.id) || [] : [];
      const latestTrailPoint = trail.length > 0 ? trail[trail.length - 1] : null;

      return {
        rideId: b.id,
        bookingReference: b.bookingReference,
        status: b.bookingStatus,
        tripStatus: b.trip?.tripStatus || 'IN_TRANSIT',
        startedAt: startTime.toISOString(),
        createdAt: b.createdAt.toISOString(),
        updatedAt: b.updatedAt.toISOString(),
        subcity: b.subcity || null,
        pickup: {
          title: b.pickupLocation,
          latitude: b.pickupLatitude,
          longitude: b.pickupLongitude,
        },
        destination: {
          title: b.destinationLocation,
          latitude: b.destinationLatitude,
          longitude: b.destinationLongitude,
        },
        driver: b.driver
          ? {
              id: b.driver.id,
              fullName: b.driver.fullName,
              phone: b.driver.phoneNumber,
              profileImage: b.driver.profileImage,
              rating: b.driver.rating,
            }
          : null,
        passenger: b.passenger
          ? {
              id: b.passenger.id,
              fullName: b.passenger.fullName,
              phone: b.passengerContactPhone || b.passenger.phoneNumber,
            }
          : null,
        vehicle: b.vehicle || null,
        latestLocation: hasValidCoord
          ? {
              latitude: lat!,
              longitude: lon!,
              speedKmh: latestTrailPoint?.speedKmh ?? 0,
              heading: latestTrailPoint?.heading ?? null,
              updatedAt: updatedAtIso,
            }
          : null,
        locationFreshness: freshness,
        trackingQuality: session?.trackingQuality || 'GOOD',
        distanceMeters,
        durationSeconds,
        estimatedFare: Number(fareBreakdown?.totalFare ?? b.estimatedFare ?? 0),
        currency: b.currency || 'ETB',
        trail,
        stateVersion: b.updatedAt.getTime(),
      };
    });

    if (adminContext?.actorId) {
      void auditService.record({
        actorId: adminContext.actorId,
        actorType: ActorType.ADMIN,
        action: 'ADMIN_LIVE_RIDES_VIEWED',
        entityType: 'Booking',
        entityId: 'live-rides-snapshot',
        ipAddress: adminContext.ipAddress,
        userAgent: adminContext.userAgent,
        metadata: { activeCount: items.length, page, limit },
      });
    }

    return {
      rides: items,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
      syncedAt: new Date().toISOString(),
    };
  }
}

export const adminLiveRidesService = new AdminLiveRidesService();
