import { prisma } from '../../core/database/prisma';
import {
  BookingStatus,
  TripStatus,
  TrackingSessionStatus,
  LocationValidationStatus,
  DestinationRevisionStatus,
  DriverAvailabilityStatus,
  DriverVerificationStatus,
  AccountStatus,
  ActorType,
  VehicleType,
} from '@prisma/client';
import { fareService } from '../fares/fare.service';
import { driverEarningsService } from '../earnings/driverEarnings.service';
import { logger } from '../../core/logging/logger';
import { emitAvailabilityChanged, emitToAdminLiveRides, emitToDriver, emitToPassenger, emitToRide } from '../realtime/rideSocket';
import { isValidRouteCoordinate, orsRoutingService } from '../routing/orsRouting.service';
import { AppError } from '../../core/errors/appError';

const lastAdminGpsBroadcastMs = new Map<string, { ts: number; quality: string }>();

function isValidCoordinate(lat: unknown, lon: unknown): lat is number {
  return (
    typeof lat === 'number' &&
    typeof lon === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= -90 &&
    lat <= 90 &&
    lon >= -180 &&
    lon <= 180
  );
}

export interface LocationSampleInput {
  sampleId?: string;
  latitude: number;
  longitude: number;
  accuracy: number;
  speed?: number | null;
  heading?: number | null;
  altitude?: number | null;
  deviceTimestamp: string | Date;
  sequenceNumber?: number;
}

export class TripService {
  /**
   * Driver starts journey when passenger enters vehicle.
   * Locks authoritative fare snapshot, creates GPS tracking session, updates ride status.
   */
  async startJourney(
    rideId: string,
    driverId: string,
    initialLocation?: { latitude: number; longitude: number; accuracy?: number } | null
  ) {
    if (
      initialLocation &&
      !isValidCoordinate(initialLocation.latitude, initialLocation.longitude)
    ) {
      throw new Error('INVALID_COORDINATES: Valid GPS latitude and longitude are required');
    }

    const [booking, driver] = await Promise.all([
      prisma.booking.findUnique({
        where: { id: rideId },
        include: {
          vehicle: true,
          trip: true,
          trackingSession: true,
          subcity: { select: { id: true, name: true } },
        },
      }),
      prisma.driver.findFirst({
        where: { id: driverId, deletedAt: null },
        include: {
          subcities: { select: { subcityId: true } },
        },
      }),
    ]);

    if (!booking) {
      throw new Error('RIDE_NOT_FOUND: Ride does not exist');
    }

    if (booking.driverId !== driverId) {
      throw new Error('UNAUTHORIZED_DRIVER: You are not assigned to this ride');
    }

    if (
      !driver ||
      driver.accountStatus !== AccountStatus.ACTIVE ||
      driver.verificationStatus !== DriverVerificationStatus.APPROVED
    ) {
      throw new Error('UNAUTHORIZED_DRIVER: Driver account is not eligible to start trips');
    }

    if (booking.bookingStatus === BookingStatus.TRIP_STARTED) {
      const existingLatitude = booking.trackingSession?.lastLatitude;
      const existingLongitude = booking.trackingSession?.lastLongitude;
      const idempotentCoord =
        isValidCoordinate(existingLatitude, existingLongitude)
          ? { latitude: existingLatitude, longitude: existingLongitude }
          : initialLocation
            ? { latitude: initialLocation.latitude, longitude: initialLocation.longitude }
            : null;
      const idempotentLocation = idempotentCoord
        ? {
            ...idempotentCoord,
            accuracy: initialLocation?.accuracy ?? 5.0,
            updatedAt: (booking.trackingSession?.lastValidLocationAt || new Date()).toISOString(),
          }
        : null;
      const idempotentPayload = {
        rideId: booking.id,
        tripId: booking.trip?.id || null,
        bookingReference: booking.bookingReference,
        status: BookingStatus.TRIP_STARTED,
        tripStatus: booking.trip?.tripStatus || TripStatus.IN_TRANSIT,
        startedAt: (booking.startedAt || booking.trackingSession?.startedAt || new Date()).toISOString(),
        startLocation:
          booking.trip?.startLatitude != null && booking.trip?.startLongitude != null
            ? { latitude: booking.trip.startLatitude, longitude: booking.trip.startLongitude }
            : initialLocation,
        latestLocation: idempotentLocation,
        distanceMeters: booking.trackingSession?.officialDistanceMeters ?? 0,
        durationSeconds: 0,
        stateVersion: Date.now(),
      };
      emitToPassenger(booking.passengerId, 'trip:started', idempotentPayload);
      emitToRide(booking.id, 'trip:started', idempotentPayload);
      return booking;
    }

    if (
      booking.bookingStatus !== BookingStatus.REQUESTED &&
      booking.bookingStatus !== BookingStatus.DRIVER_ASSIGNED &&
      booking.bookingStatus !== BookingStatus.DRIVER_ARRIVING &&
      booking.bookingStatus !== BookingStatus.DRIVER_ARRIVED
    ) {
      throw new Error(`CANNOT_START: Cannot start ride in status ${booking.bookingStatus}`);
    }

    const vehicleType = booking.vehicle?.vehicleType || VehicleType.STANDARD_SEDAN;
    const rates = await fareService.getActiveFareConfig(vehicleType);

    const startedAt = new Date();

    const updatedBooking = await prisma.$transaction(async (tx) => {
      // 1. Lock immutable TripFareSnapshot
      await tx.tripFareSnapshot.upsert({
        where: { bookingId: booking.id },
        update: {},
        create: {
          bookingId: booking.id,
          pricingVersion: 'v1-gondar',
          baseFare: rates.baseFare,
          perKilometreRate: rates.perKilometreRate,
          perMinuteRate: rates.perMinuteRate,
          minimumFare: rates.minimumFare,
          currency: rates.currency,
          calculationMethod: 'STANDARD_GPS_HAVERSINE',
        },
      });

      // 2. Create GPS tracking session
      const session = await tx.tripTrackingSession.upsert({
        where: { bookingId: booking.id },
        update: {
          status: TrackingSessionStatus.ACTIVE,
          trackingQuality: 'GOOD',
          startedAt,
          lastValidLocationAt: initialLocation ? startedAt : undefined,
          lastLatitude: initialLocation?.latitude,
          lastLongitude: initialLocation?.longitude,
        },
        create: {
          bookingId: booking.id,
          driverId,
          status: TrackingSessionStatus.ACTIVE,
          trackingQuality: 'GOOD',
          startedAt,
          officialDistanceMeters: 0,
          lastValidLocationAt: initialLocation ? startedAt : undefined,
          lastLatitude: initialLocation?.latitude,
          lastLongitude: initialLocation?.longitude,
          totalSamplesCount: initialLocation ? 1 : 0,
          validSamplesCount: initialLocation ? 1 : 0,
        },
      });

      // 3. Save initial location sample
      if (initialLocation) {
        await tx.tripLocationSample.create({
          data: {
            trackingSessionId: session.id,
            latitude: initialLocation.latitude,
            longitude: initialLocation.longitude,
            accuracy: initialLocation.accuracy ?? 5.0,
            deviceTimestamp: startedAt,
            sequenceNumber: 1,
            validationStatus: LocationValidationStatus.VALID,
            distanceFromPrevMeters: 0,
          },
        });
      }

      // 4. Update Booking and Trip states
      await tx.booking.update({
        where: { id: booking.id },
        data: {
          bookingStatus: BookingStatus.TRIP_STARTED,
          startedAt,
        },
      });

      await tx.trip.upsert({
        where: { bookingId: booking.id },
        update: {
          tripStatus: TripStatus.IN_TRANSIT,
          startedAt,
          startLatitude: initialLocation?.latitude,
          startLongitude: initialLocation?.longitude,
        },
        create: {
          bookingId: booking.id,
          driverId,
          vehicleId: booking.vehicleId || null,
          tripStatus: TripStatus.IN_TRANSIT,
          startedAt,
          startLatitude: initialLocation?.latitude,
          startLongitude: initialLocation?.longitude,
        },
      });

      // 5. Update driver availability to ON_TRIP
      await tx.driver.update({
        where: { id: driverId },
        data: {
          availabilityStatus: DriverAvailabilityStatus.ON_TRIP,
          currentLatitude: initialLocation?.latitude,
          currentLongitude: initialLocation?.longitude,
          lastLocationUpdate: initialLocation ? startedAt : undefined,
        },
      });

      // 6. Audit log
      await tx.auditLog.create({
        data: {
          driverId,
          passengerId: booking.passengerId,
          actorId: driverId,
          actorType: ActorType.DRIVER,
          action: 'JOURNEY_STARTED',
          entityType: 'Booking',
          entityId: booking.id,
          metadata: { initialLocation, startedAt },
        },
      });

      return tx.booking.findUnique({
        where: { id: booking.id },
        include: {
          trackingSession: true,
          fareSnapshot: true,
          trip: true,
          subcity: { select: { id: true, name: true, slug: true } },
          passenger: { select: { id: true, fullName: true, phoneNumber: true } },
          driver: { select: { id: true, fullName: true, phoneNumber: true, profileImage: true, rating: true } },
          vehicle: { select: { id: true, plateNumber: true, make: true, vehicleModel: true, vehicleColor: true, vehicleType: true } },
        },
      });
    });

    const eventPayload = {
      rideId: booking.id,
      tripId: updatedBooking?.trip?.id || null,
      bookingReference: booking.bookingReference,
      status: BookingStatus.TRIP_STARTED,
      tripStatus: TripStatus.IN_TRANSIT,
      startedAt: startedAt.toISOString(),
      startLocation: initialLocation,
      latestLocation: initialLocation
      ? {
          latitude: initialLocation.latitude,
          longitude: initialLocation.longitude,
          accuracy: initialLocation.accuracy ?? 5.0,
          updatedAt: startedAt.toISOString(),
        }
      : null,
      pickupLocation: booking.pickupLocation,
      destinationLocation: booking.destinationLocation,
      pickupLatitude: booking.pickupLatitude ?? null,
      pickupLongitude: booking.pickupLongitude ?? null,
      destinationLatitude: booking.destinationLatitude ?? null,
      destinationLongitude: booking.destinationLongitude ?? null,
      distanceMeters: 0,
      durationSeconds: 0,
      fareRates: rates,
      driver: updatedBooking?.driver
        ? {
            id: updatedBooking.driver.id,
            fullName: updatedBooking.driver.fullName,
            phone: updatedBooking.driver.phoneNumber,
            profileImage: updatedBooking.driver.profileImage,
            rating: updatedBooking.driver.rating,
          }
        : null,
      vehicle: updatedBooking?.vehicle || null,
      stateVersion: startedAt.getTime(),
    };

    emitToPassenger(booking.passengerId, 'trip:started', eventPayload);
    emitToDriver(driverId, 'trip:started', eventPayload);
    emitToRide(booking.id, 'trip:started', eventPayload);
    emitToPassenger(booking.passengerId, 'trip:state:updated', eventPayload);
    emitToRide(booking.id, 'trip:state:updated', eventPayload);
    emitToAdminLiveRides('liveRide:started', {
      rideId: booking.id,
      bookingReference: booking.bookingReference,
      status: BookingStatus.TRIP_STARTED,
      tripStatus: TripStatus.IN_TRANSIT,
      startedAt: startedAt.toISOString(),
      createdAt: (booking.createdAt || startedAt).toISOString(),
      updatedAt: startedAt.toISOString(),
      subcity: updatedBooking?.subcity || booking.subcity || null,
      pickup: {
        title: booking.pickupLocation,
        latitude: booking.pickupLatitude,
        longitude: booking.pickupLongitude,
      },
      destination: {
        title: booking.destinationLocation,
        latitude: booking.destinationLatitude,
        longitude: booking.destinationLongitude,
      },
      driver: updatedBooking?.driver || null,
      passenger: updatedBooking?.passenger
        ? {
            id: updatedBooking.passenger.id,
            fullName: updatedBooking.passenger.fullName,
            phone: booking.passengerContactPhone || updatedBooking.passenger.phoneNumber,
          }
        : null,
      vehicle: updatedBooking?.vehicle || null,
      latestLocation: initialLocation
        ? {
            latitude: initialLocation.latitude,
            longitude: initialLocation.longitude,
            speedKmh: 0,
            heading: null,
            updatedAt: startedAt.toISOString(),
          }
        : null,
      locationFreshness: initialLocation ? 'LIVE' : 'NO_GPS_YET',
      trackingQuality: initialLocation ? 'GOOD' : 'WAITING',
      distanceMeters: 0,
      durationSeconds: 0,
      estimatedFare: Number(booking.estimatedFare ?? 0),
      currency: booking.currency || 'ETB',
      stateVersion: startedAt.getTime(),
    });
    emitAvailabilityChanged({
      driverId,
      availabilityStatus: DriverAvailabilityStatus.ON_TRIP,
      subcityIds: Array.from(
        new Set([...(driver.primarySubcityId ? [driver.primarySubcityId] : []), ...driver.subcities.map((s) => s.subcityId)])
      ),
    });

    return updatedBooking;
  }

  /**
   * Driver sends batch of GPS telematics samples during journey.
   * Filters GPS noise (accuracy > 35m), unreasonable speeds (> 140km/h), and spatial jumps.
   * Atomically computes validated road distance using Haversine formula.
   */
  async ingestLocationSamples(rideId: string, driverId: string, samples: LocationSampleInput[]) {
    if (!samples || samples.length === 0) {
      return { success: true, processedCount: 0 };
    }
    if (samples.length > 50) {
      throw new Error('INVALID_COORDINATES: Maximum 50 GPS samples allowed per batch');
    }

    for (const s of samples) {
      if (!isValidCoordinate(Number(s?.latitude), Number(s?.longitude))) {
        throw new Error('INVALID_COORDINATES: GPS latitude and longitude must be valid coordinates');
      }
      if (s.accuracy !== undefined && (!Number.isFinite(Number(s.accuracy)) || Number(s.accuracy) < 0)) {
        throw new Error('INVALID_COORDINATES: GPS accuracy must be a non-negative number');
      }
      if (!s.deviceTimestamp || Number.isNaN(new Date(s.deviceTimestamp).getTime())) {
        throw new Error('INVALID_COORDINATES: Valid deviceTimestamp is required');
      }
    }

    const [session, booking] = await Promise.all([
      prisma.tripTrackingSession.findUnique({
        where: { bookingId: rideId },
      }),
      prisma.booking.findUnique({
        where: { id: rideId },
        include: { fareSnapshot: true },
      }),
    ]);

    if (!session || session.status !== TrackingSessionStatus.ACTIVE || !booking || booking.bookingStatus !== BookingStatus.TRIP_STARTED) {
      throw new Error('NO_ACTIVE_SESSION: No active tracking session found for this ride');
    }

    if (session.driverId !== driverId) {
      throw new Error('UNAUTHORIZED_DRIVER: You are not the authorized driver for this tracking session');
    }

    // 1. Sort samples chronologically by deviceTimestamp
    const sorted = [...samples].sort(
      (a, b) => new Date(a.deviceTimestamp).getTime() - new Date(b.deviceTimestamp).getTime()
    );

    // 2. Fetch existing sample timestamps to guarantee idempotency and eliminate duplicate submissions
    const timestampsToCheck = sorted.map((s) => new Date(s.deviceTimestamp));
    const existingSamples = await prisma.tripLocationSample.findMany({
      where: {
        trackingSessionId: session.id,
        deviceTimestamp: { in: timestampsToCheck },
      },
      select: { deviceTimestamp: true },
    });

    const existingTimeSet = new Set(
      existingSamples.map((s) => s.deviceTimestamp.getTime())
    );

    // Filter out already ingested samples (idempotent deduplication)
    const freshSamples = sorted.filter(
      (s) => !existingTimeSet.has(new Date(s.deviceTimestamp).getTime())
    );

    if (freshSamples.length === 0) {
      // Completely idempotent duplicate batch — return current session distance cleanly
      return {
        success: true,
        processedCount: 0,
        duplicateCount: samples.length,
        additionalDistanceMeters: 0,
        totalOfficialDistanceMeters: session.officialDistanceMeters,
        trackingQuality: session.trackingQuality,
      };
    }

    let currentLat = session.lastLatitude;
    let currentLon = session.lastLongitude;
    let lastTimestamp = session.lastValidLocationAt?.getTime() || Date.now();
    let additionalDistanceMeters = 0;
    let validCount = 0;
    let sequenceNumber = session.totalSamplesCount;

    const samplesToInsert: any[] = [];

    for (const sample of freshSamples) {
      sequenceNumber += 1;
      const sampleTime = new Date(sample.deviceTimestamp).getTime();
      const dtSeconds = Math.max(1, (sampleTime - lastTimestamp) / 1000);

      let status: LocationValidationStatus = LocationValidationStatus.VALID;
      let stepDistance = 0;

      // 1. Filter forward-clock tampering or implausible future timestamps (> 120s ahead of server)
      const now = Date.now();
      if (sampleTime > now + 120000) {
        status = LocationValidationStatus.REJECTED_SPEED;
      }

      // 2. Filter poor GPS accuracy (> 35 meters)
      if (sample.accuracy > 35.0) {
        status = LocationValidationStatus.REJECTED_ACCURACY;
      }

      // 3. Filter unreasonable speeds (> 38.8 m/s = 140 km/h)
      if (sample.speed !== undefined && sample.speed !== null && sample.speed > 38.8) {
        status = LocationValidationStatus.REJECTED_SPEED;
      }

      // 4. Coordinate Jump & Offline Gap Reconciliation Filter
      if (status === LocationValidationStatus.VALID && currentLat !== null && currentLon !== null) {
        const rawCrowDistance = fareService.calculateHaversineDistanceMeters(
          currentLat,
          currentLon,
          sample.latitude,
          sample.longitude
        );

        const calculatedSpeed = rawCrowDistance / dtSeconds;

        if (dtSeconds > 45.0) {
          // Offline period occurred! Apply approved platform reconciliation policy
          if (dtSeconds <= 600.0 && calculatedSpeed <= 35.0) {
            // Driver was travelling while disconnected: reconcile distance with 1.25 urban road factor
            stepDistance = Math.round(rawCrowDistance * 1.25);
            status = LocationValidationStatus.VALID;
          } else if (calculatedSpeed > 45.0) {
            // Impossible spatial leap detected during disconnection
            status = LocationValidationStatus.REJECTED_JUMP;
            stepDistance = 0;
          } else {
            // Extended gap (> 10 mins): cap distance to direct crow distance
            stepDistance = Math.min(rawCrowDistance, 4000);
          }
        } else {
          // Normal live interval: ignore stationary GPS drift (< 5m) and impossible leaps (> 45 m/s)
          if (calculatedSpeed > 45.0) {
            status = LocationValidationStatus.REJECTED_JUMP;
            stepDistance = 0;
          } else if (rawCrowDistance < 5) {
            stepDistance = 0;
          } else {
            stepDistance = rawCrowDistance;
          }
        }
      }

      // If valid, accumulate official distance and advance current position (ignore out-of-order older timestamps)
      if (status === LocationValidationStatus.VALID) {
        additionalDistanceMeters += stepDistance;
        if (sampleTime >= lastTimestamp) {
          currentLat = sample.latitude;
          currentLon = sample.longitude;
          lastTimestamp = sampleTime;
        }
        validCount += 1;
      }

      samplesToInsert.push({
        trackingSessionId: session.id,
        latitude: sample.latitude,
        longitude: sample.longitude,
        accuracy: sample.accuracy,
        speed: sample.speed ?? null,
        heading: sample.heading ?? null,
        altitude: sample.altitude ?? null,
        deviceTimestamp: new Date(sample.deviceTimestamp),
        sequenceNumber,
        validationStatus: status,
        distanceFromPrevMeters: stepDistance,
      });
    }

    // Determine tracking quality / interruption status
    const now = Date.now();
    const timeSinceLastValidSeconds = (now - lastTimestamp) / 1000;
    const isInterrupted = timeSinceLastValidSeconds > 45.0;
    const trackingQuality = isInterrupted ? 'INTERRUPTED' : 'GOOD';

    // Batch persist samples and update session totals
    await prisma.$transaction([
      prisma.tripLocationSample.createMany({
        data: samplesToInsert,
      }),
      prisma.tripTrackingSession.update({
        where: { id: session.id },
        data: {
          officialDistanceMeters: { increment: Math.round(additionalDistanceMeters) },
          totalSamplesCount: sequenceNumber,
          validSamplesCount: { increment: validCount },
          lastValidLocationAt: currentLat !== null ? new Date(lastTimestamp) : undefined,
          lastLatitude: currentLat,
          lastLongitude: currentLon,
          trackingQuality,
          interruptionCount: isInterrupted ? { increment: 1 } : undefined,
        },
      }),
      prisma.driver.update({
        where: { id: driverId },
        data: {
          currentLatitude: currentLat,
          currentLongitude: currentLon,
          lastLocationUpdate: new Date(),
        },
      }),
    ]);

    const totalOfficialDistanceMeters = session.officialDistanceMeters + Math.round(additionalDistanceMeters);
    const durationSeconds = Math.max(1, Math.round((Date.now() - session.startedAt.getTime()) / 1000));
    const latestSample = freshSamples[freshSamples.length - 1];
    const fareBreakdown = booking.fareSnapshot
      ? fareService.computeFare(
        {
          baseFare: Number(booking.fareSnapshot.baseFare),
          perKilometreRate: Number(booking.fareSnapshot.perKilometreRate),
          perMinuteRate: Number(booking.fareSnapshot.perMinuteRate),
          minimumFare: Number(booking.fareSnapshot.minimumFare),
          currency: booking.fareSnapshot.currency,
        },
        totalOfficialDistanceMeters,
        durationSeconds
      )
      : null;

    if (currentLat !== null && currentLon !== null) {
      const locationPayload = {
        rideId,
        latitude: currentLat,
        longitude: currentLon,
        accuracy: latestSample?.accuracy ?? null,
        heading: latestSample?.heading ?? null,
        speed: latestSample?.speed ?? null,
        distanceMeters: totalOfficialDistanceMeters,
        durationSeconds,
        trackingQuality,
        updatedAt: new Date(lastTimestamp).toISOString(),
      };
      emitToPassenger(booking.passengerId, 'trip:location:update', locationPayload);
      emitToDriver(driverId, 'trip:location:update', locationPayload);
      emitToRide(rideId, 'trip:location:update', locationPayload);

      const nowBroadcastMs = Date.now();
      const prevBroadcast = lastAdminGpsBroadcastMs.get(rideId);
      const shouldBroadcastToAdmin =
        !prevBroadcast ||
        nowBroadcastMs - prevBroadcast.ts >= 1000 ||
        prevBroadcast.quality !== trackingQuality;
      if (shouldBroadcastToAdmin) {
        lastAdminGpsBroadcastMs.set(rideId, { ts: nowBroadcastMs, quality: trackingQuality });
        emitToAdminLiveRides('liveRide:locationUpdated', {
          rideId,
          driverId,
          latitude: currentLat,
          longitude: currentLon,
          speedKmh:
            latestSample?.speed !== null && latestSample?.speed !== undefined
              ? Math.round(Number(latestSample.speed) * 3.6)
              : null,
          heading: latestSample?.heading ?? null,
          accuracy: latestSample?.accuracy ?? null,
          distanceMeters: totalOfficialDistanceMeters,
          durationSeconds,
          trackingQuality,
          updatedAt: locationPayload.updatedAt,
          stateVersion: nowBroadcastMs,
        });
      }
    }

    if (fareBreakdown) {
      const farePayload = {
        rideId,
        distanceMeters: totalOfficialDistanceMeters,
        durationSeconds,
        fareBreakdown,
      };
      emitToPassenger(booking.passengerId, 'trip:fare:updated', farePayload);
      emitToDriver(driverId, 'trip:fare:updated', farePayload);
      emitToRide(rideId, 'trip:fare:updated', farePayload);
    }

    return {
      success: true,
      processedCount: freshSamples.length,
      duplicateCount: samples.length - freshSamples.length,
      validCount,
      additionalDistanceMeters: Math.round(additionalDistanceMeters),
      totalOfficialDistanceMeters,
      durationSeconds,
      lastLatitude: currentLat,
      lastLongitude: currentLon,
      lastLocationUpdateAt: new Date(lastTimestamp).toISOString(),
      trackingQuality,
      fareBreakdown,
    };
  }

  /**
   * Passenger requests destination change during active journey.
   * Total Estimated Distance = Validated Distance Already Travelled + Remaining Road Distance.
   * Does NOT double count completed route.
   */
  async requestDestinationChange(
    rideId: string,
    passengerId: string,
    dto: { newDestination: string; newLatitude: number; newLongitude: number }
  ) {
    const booking = await prisma.booking.findUnique({
      where: { id: rideId },
      include: {
        trackingSession: true,
        fareSnapshot: true,
      },
    });

    if (!booking) {
      throw new Error('RIDE_NOT_FOUND: Ride does not exist');
    }

    if (booking.passengerId !== passengerId) {
      throw new Error('FORBIDDEN: You do not have permission to modify this ride');
    }

    if (booking.bookingStatus !== BookingStatus.TRIP_STARTED) {
      throw new Error('CANNOT_CHANGE: Destination can only be revised while the journey is in progress');
    }

    const session = booking.trackingSession;
    const snapshot = booking.fareSnapshot;

    if (!session || !snapshot) {
      throw new Error('INVALID_SESSION: Missing tracking session or fare snapshot for active journey');
    }

    // 1. Distance already travelled (official validated distance)
    const distanceTravelledMeters = session.officialDistanceMeters;

    // 2. Current driver location
    const currentLat = session.lastLatitude ?? booking.pickupLatitude;
    const currentLon = session.lastLongitude ?? booking.pickupLongitude;

    // 3. Estimated remaining distance to new destination (with 1.25 urban road factor)
    const remainingCrowFly = fareService.calculateHaversineDistanceMeters(
      currentLat,
      currentLon,
      dto.newLatitude,
      dto.newLongitude
    );
    const remainingEstimatedMeters = Math.max(300, Math.round(remainingCrowFly * 1.25));

    // 4. Total revised distance = Travelled + Remaining
    const totalRevisedDistanceMeters = distanceTravelledMeters + remainingEstimatedMeters;

    // 5. Estimated total duration
    const remainingMinutes = Math.ceil(remainingEstimatedMeters / 400);
    const elapsedMinutes = Math.round((Date.now() - session.startedAt.getTime()) / 60000);
    const totalDurationSeconds = (elapsedMinutes + remainingMinutes) * 60;

    // 6. Calculate revised estimated fare using saved snapshot rates
    const snapshotRates = {
      baseFare: Number(snapshot.baseFare),
      perKilometreRate: Number(snapshot.perKilometreRate),
      perMinuteRate: Number(snapshot.perMinuteRate),
      minimumFare: Number(snapshot.minimumFare),
      currency: snapshot.currency,
    };

    const revisedFareResult = fareService.computeFare(
      snapshotRates,
      totalRevisedDistanceMeters,
      totalDurationSeconds
    );

    // 7. Get next revision number
    const count = await prisma.rideDestinationRevision.count({
      where: { bookingId: rideId },
    });

    const revision = await prisma.rideDestinationRevision.create({
      data: {
        bookingId: rideId,
        revisionNumber: count + 1,
        previousDestination: booking.destinationLocation,
        previousLatitude: booking.destinationLatitude,
        previousLongitude: booking.destinationLongitude,
        newDestination: dto.newDestination,
        newLatitude: dto.newLatitude,
        newLongitude: dto.newLongitude,
        distanceTravelledAtRevisionMeters: distanceTravelledMeters,
        remainingEstimatedDistanceMeters: remainingEstimatedMeters,
        previousEstimatedFare: booking.estimatedFare,
        revisedEstimatedFare: revisedFareResult.totalFare,
        status: DestinationRevisionStatus.PENDING,
        requestedBy: ActorType.PASSENGER,
      },
    });

    logger.info(
      { rideId, revisionId: revision.id, revisedFare: revisedFareResult.totalFare },
      'Destination revision proposal created'
    );

    return {
      revision,
      fareBreakdown: revisedFareResult,
    };
  }

  /**
   * Driver approves or rejects mid-journey destination change proposal
   */
  async respondToDestinationChange(rideId: string, driverId: string, revisionId: string, approve: boolean) {
    const booking = await prisma.booking.findUnique({
      where: { id: rideId },
      include: { destinationRevisions: { where: { id: revisionId } } },
    });

    if (!booking) {
      throw new Error('RIDE_NOT_FOUND: Ride does not exist');
    }

    if (booking.driverId !== driverId) {
      throw new Error('UNAUTHORIZED_DRIVER: You are not assigned to this ride');
    }

    const revision = booking.destinationRevisions[0];
    if (!revision || revision.status !== DestinationRevisionStatus.PENDING) {
      throw new Error('REVISION_NOT_PENDING: This destination change proposal is no longer pending');
    }

    const respondedAt = new Date();

    if (!approve) {
      return prisma.rideDestinationRevision.update({
        where: { id: revisionId },
        data: {
          status: DestinationRevisionStatus.REJECTED_BY_DRIVER,
          respondedAt,
        },
      });
    }

    // Driver approved: update destination & revised fare on Booking
    return prisma.$transaction(async (tx) => {
      const updatedRevision = await tx.rideDestinationRevision.update({
        where: { id: revisionId },
        data: {
          status: DestinationRevisionStatus.ACCEPTED_BY_DRIVER,
          respondedAt,
        },
      });

      await tx.booking.update({
        where: { id: rideId },
        data: {
          destinationLocation: revision.newDestination,
          destinationLatitude: revision.newLatitude,
          destinationLongitude: revision.newLongitude,
          estimatedFare: revision.revisedEstimatedFare,
          estimatedDistanceMeters:
            revision.distanceTravelledAtRevisionMeters + revision.remainingEstimatedDistanceMeters,
        },
      });

      // Audit log
      await tx.auditLog.create({
        data: {
          driverId,
          actorId: driverId,
          actorType: ActorType.DRIVER,
          action: 'DESTINATION_CHANGE_ACCEPTED',
          entityType: 'Booking',
          entityId: rideId,
          metadata: {
            revisionId,
            newDestination: revision.newDestination,
            revisedFare: revision.revisedEstimatedFare,
          },
        },
      });

      return updatedRevision;
    });
  }

  /**
   * Driver completes journey when destination is reached.
   * Authoritative calculation: duration from server timestamps, distance from validated GPS samples,
   * pricing calculated from locked TripFareSnapshot.
   */
  async completeJourney(
    rideId: string,
    driverId: string,
    finalLocation?: { latitude: number; longitude: number; accuracy?: number }
  ) {
    let stage = 'GPS_VALIDATION';
    try {
      if (finalLocation && isValidCoordinate(finalLocation.latitude, finalLocation.longitude)) {
        logger.info({ stage, rideId, driverId }, '[TRIP_COMPLETION] GPS_VALIDATION');
        try {
          await this.ingestLocationSamples(rideId, driverId, [
            {
              latitude: finalLocation.latitude,
              longitude: finalLocation.longitude,
              accuracy: finalLocation.accuracy ?? 10,
              deviceTimestamp: new Date().toISOString(),
            },
          ]);
        } catch {
          // Non-fatal if session is already completing or sample is noisy
        }
      }

      stage = 'TRIP_LOOKUP';
      logger.info({ stage, rideId, driverId }, '[TRIP_COMPLETION] TRIP_LOOKUP');

    const [booking, driver] = await Promise.all([
      prisma.booking.findUnique({
        where: { id: rideId },
        include: {
          trackingSession: true,
          fareSnapshot: true,
          trip: true,
          vehicle: {
            select: {
              vehicleType: true,
            },
          },
          payment: {
            select: {
              id: true,
              paymentMethod: true,
              paymentStatus: true,
            },
          },
        },
      }),
      prisma.driver.findFirst({
        where: { id: driverId, deletedAt: null },
        include: { subcities: { select: { subcityId: true } } },
      }),
    ]);

    if (!booking) {
      throw new Error('RIDE_NOT_FOUND: Ride does not exist');
    }

    if (booking.driverId !== driverId) {
      throw new Error('UNAUTHORIZED_DRIVER: You are not assigned to this ride');
    }

    stage = 'STATUS_VALIDATION';
    logger.info({ stage, rideId, driverId, bookingStatus: booking.bookingStatus }, '[TRIP_COMPLETION] STATUS_VALIDATION');

    if (booking.bookingStatus === BookingStatus.TRIP_COMPLETED) {
      // Idempotent retry: return the exact same completion contract without duplicating records
      const session = booking.trackingSession;
      const snapshot = booking.fareSnapshot;
      const distanceMeters = Math.max(
        0,
        session?.officialDistanceMeters ?? booking.trip?.actualDistanceMeters ?? snapshot?.actualDistanceMeters ?? 0
      );
      const startedAtSource =
        booking.startedAt || session?.startedAt || booking.trip?.startedAt || booking.createdAt || new Date();
      const startedAtMs = new Date(startedAtSource).getTime();
      const completedAtSource =
        booking.completedAt || session?.endedAt || booking.trip?.completedAt || new Date();
      const completedAtDate = new Date(completedAtSource);
      const durationSeconds = Math.max(
        1,
        booking.trip?.actualDurationSeconds ??
        snapshot?.durationSeconds ??
        Math.round((completedAtDate.getTime() - startedAtMs) / 1000)
      );
      const rates = snapshot
        ? {
          baseFare: Number(snapshot.baseFare),
          perKilometreRate: Number(snapshot.perKilometreRate),
          perMinuteRate: Number(snapshot.perMinuteRate),
          minimumFare: Number(snapshot.minimumFare),
          currency: snapshot.currency,
        }
        : await fareService.getActiveFareConfig(booking.vehicle?.vehicleType || VehicleType.STANDARD_SEDAN);

      const fareBreakdown = fareService.computeFare(rates, distanceMeters, durationSeconds);
      if (booking.finalFare !== null && booking.finalFare !== undefined) {
        fareBreakdown.totalFare = Number(booking.finalFare);
      }

      const endLat = booking.trip?.endLatitude ?? session?.lastLatitude ?? null;
      const endLon = booking.trip?.endLongitude ?? session?.lastLongitude ?? null;

      return {
        ...booking,
        booking,
        fareBreakdown,
        distanceMeters,
        durationSeconds,
        completedAt: completedAtDate.toISOString(),
        endLocation: endLat !== null && endLon !== null ? { latitude: endLat, longitude: endLon } : null,
        idempotent: true,
      };
    }

    if (booking.bookingStatus !== BookingStatus.TRIP_STARTED) {
      throw new Error(`CANNOT_COMPLETE: Cannot complete a ride with status ${booking.bookingStatus}`);
    }

    const session = booking.trackingSession;
    const snapshot = booking.fareSnapshot;

    const completedAt = new Date();
    const startedAt = session?.startedAt || booking.startedAt || booking.trip?.startedAt || booking.updatedAt || completedAt;
    const durationSeconds = Math.max(1, Math.round((completedAt.getTime() - startedAt.getTime()) / 1000));
    const finalDistanceMeters = Math.max(
      0,
      session?.officialDistanceMeters ?? booking.trip?.actualDistanceMeters ?? 0
    );

    const snapshotRates = snapshot
      ? {
        baseFare: Number(snapshot.baseFare),
        perKilometreRate: Number(snapshot.perKilometreRate),
        perMinuteRate: Number(snapshot.perMinuteRate),
        minimumFare: Number(snapshot.minimumFare),
        currency: snapshot.currency,
      }
      : await fareService.getActiveFareConfig(booking.vehicle?.vehicleType || VehicleType.STANDARD_SEDAN);

    stage = 'FARE_CALCULATION';
    const fareBreakdown = fareService.computeFare(snapshotRates, finalDistanceMeters, durationSeconds);
    logger.info({ stage, rideId, driverId, totalFare: fareBreakdown.totalFare, finalDistanceMeters, durationSeconds }, '[TRIP_COMPLETION] FARE_CALCULATION');

    const endLat =
      finalLocation && isValidCoordinate(finalLocation.latitude, finalLocation.longitude)
        ? finalLocation.latitude
        : session?.lastLatitude ?? booking.trip?.startLatitude ?? booking.pickupLatitude ?? null;
    const endLon =
      finalLocation && isValidCoordinate(finalLocation.latitude, finalLocation.longitude)
        ? finalLocation.longitude
        : session?.lastLongitude ?? booking.trip?.startLongitude ?? booking.pickupLongitude ?? null;

    stage = 'TRANSACTION_START';
    logger.info({ stage, rideId, driverId }, '[TRIP_COMPLETION] TRANSACTION_START');

    const result = await prisma.$transaction(async (tx) => {
      stage = 'TRIP_UPDATE';
      // 1. Finalize Tracking Session (self-healing upsert if session was missing)
      await tx.tripTrackingSession.upsert({
        where: { bookingId: booking.id },
        update: {
          status: TrackingSessionStatus.COMPLETED,
          endedAt: completedAt,
          officialDistanceMeters: finalDistanceMeters,
          ...(endLat !== null && endLon !== null ? { lastLatitude: endLat, lastLongitude: endLon } : {}),
        },
        create: {
          bookingId: booking.id,
          driverId,
          status: TrackingSessionStatus.COMPLETED,
          trackingQuality: 'GOOD',
          startedAt,
          endedAt: completedAt,
          officialDistanceMeters: finalDistanceMeters,
          lastLatitude: endLat,
          lastLongitude: endLon,
        },
      });

      // 2. Finalize TripFareSnapshot (self-healing upsert if snapshot was missing)
      await tx.tripFareSnapshot.upsert({
        where: { bookingId: booking.id },
        update: {
          actualDistanceMeters: finalDistanceMeters,
          billableDistanceMeters: finalDistanceMeters,
          durationSeconds,
          distanceFare: fareBreakdown.distanceFare,
          timeFare: fareBreakdown.timeFare,
          finalFare: fareBreakdown.totalFare,
          finalizedAt: completedAt,
        },
        create: {
          bookingId: booking.id,
          pricingVersion: 'v1-gondar',
          baseFare: snapshotRates.baseFare,
          perKilometreRate: snapshotRates.perKilometreRate,
          perMinuteRate: snapshotRates.perMinuteRate,
          minimumFare: snapshotRates.minimumFare,
          currency: snapshotRates.currency,
          calculationMethod: 'STANDARD_GPS_HAVERSINE',
          actualDistanceMeters: finalDistanceMeters,
          billableDistanceMeters: finalDistanceMeters,
          durationSeconds,
          distanceFare: fareBreakdown.distanceFare,
          timeFare: fareBreakdown.timeFare,
          finalFare: fareBreakdown.totalFare,
          finalizedAt: completedAt,
        },
      });

      // 3. Complete Booking & Trip
      const updatedBooking = await tx.booking.update({
        where: { id: booking.id },
        data: {
          bookingStatus: BookingStatus.TRIP_COMPLETED,
          completedAt,
          finalFare: fareBreakdown.totalFare,
        },
      });

      const completedTrip = await tx.trip.upsert({
        where: { bookingId: booking.id },
        update: {
          tripStatus: TripStatus.COMPLETED,
          completedAt,
          endLatitude: endLat,
          endLongitude: endLon,
          actualDistanceMeters: finalDistanceMeters,
          actualDurationSeconds: durationSeconds,
          fareAmount: fareBreakdown.totalFare,
        },
        create: {
          bookingId: booking.id,
          driverId,
          vehicleId: booking.vehicleId || null,
          tripStatus: TripStatus.COMPLETED,
          startedAt: startedAt,
          completedAt,
          startLatitude: booking.trip?.startLatitude ?? null,
          startLongitude: booking.trip?.startLongitude ?? null,
          endLatitude: endLat,
          endLongitude: endLon,
          actualDistanceMeters: finalDistanceMeters,
          actualDurationSeconds: durationSeconds,
          fareAmount: fareBreakdown.totalFare,
        },
      });

      stage = 'FINANCIAL_RECORDS';
      // 3b. Record idempotent driver earning ledger entry
      const ledgerEntry = await driverEarningsService.recordTripCompletionEarning({
        tx,
        driverId,
        bookingId: booking.id,
        tripId: completedTrip.id,
        tripReference: booking.bookingReference,
        currency: snapshotRates.currency,
        fareAmountETB: fareBreakdown.totalFare,
        completedAt,
        payment: booking.payment || null,
      });

      // 4. Return Driver to AVAILABLE
      await tx.driver.update({
        where: { id: driverId },
        data: {
          availabilityStatus: DriverAvailabilityStatus.AVAILABLE,
          totalTrips: { increment: 1 },
        },
      });

      // 5. Audit log
      await tx.auditLog.create({
        data: {
          driverId,
          passengerId: booking.passengerId,
          actorId: driverId,
          actorType: ActorType.DRIVER,
          action: 'JOURNEY_COMPLETED',
          entityType: 'Booking',
          entityId: booking.id,
          metadata: {
            finalFare: fareBreakdown.totalFare,
            distanceMeters: finalDistanceMeters,
            durationSeconds,
          },
        },
      });

      return {
        booking: updatedBooking,
        tripId: completedTrip.id,
        rideId: booking.id,
        status: BookingStatus.TRIP_COMPLETED,
        tripStatus: TripStatus.COMPLETED,
        driverId: booking.driverId,
        passengerId: booking.passengerId,
        finalFare: fareBreakdown.totalFare,
        currency: fareBreakdown.currency,
        distance: fareBreakdown.distanceKm,
        duration: fareBreakdown.durationMinutes,
        pickupLocation: booking.pickupLocation,
        destinationLocation: booking.destinationLocation,
        paymentStatus: booking.payment?.paymentStatus || 'PENDING',
        paymentMethod: booking.payment?.paymentMethod || 'CASH',
        fareBreakdown,
        distanceMeters: finalDistanceMeters,
        durationSeconds,
        completedAt: completedAt.toISOString(),
        endLocation: endLat !== null && endLon !== null ? { latitude: endLat, longitude: endLon } : null,
        earningLedgerId: ledgerEntry?.id || null,
        earningStatus: ledgerEntry?.status || null,
      };
    });

    stage = 'TRANSACTION_COMMITTED';
    logger.info({ stage, rideId, driverId, earningLedgerId: result.earningLedgerId }, '[TRIP_COMPLETION] TRANSACTION_COMMITTED');

    const completedPayload = {
      rideId: booking.id,
      tripId: result.tripId,
      bookingReference: booking.bookingReference,
      status: BookingStatus.TRIP_COMPLETED,
      tripStatus: TripStatus.COMPLETED,
      driverId: booking.driverId,
      passengerId: booking.passengerId,
      finalFare: result.finalFare,
      currency: result.currency,
      distance: result.distance,
      duration: result.duration,
      pickupLocation: result.pickupLocation,
      destinationLocation: result.destinationLocation,
      paymentStatus: result.paymentStatus,
      paymentMethod: result.paymentMethod,
      startedAt: startedAt.toISOString(),
      completedAt: result.completedAt,
      distanceMeters: result.distanceMeters,
      durationSeconds: result.durationSeconds,
      fareBreakdown: result.fareBreakdown,
      endLocation: result.endLocation,
    };

    stage = 'SOCKET_EMISSION';
    lastAdminGpsBroadcastMs.delete(booking.id);
    emitToPassenger(booking.passengerId, 'trip:completed', completedPayload);
    emitToDriver(driverId, 'trip:completed', completedPayload);
    emitToRide(booking.id, 'trip:completed', completedPayload);
    emitToAdminLiveRides('liveRide:completed', {
      rideId: booking.id,
      bookingReference: booking.bookingReference,
      status: BookingStatus.TRIP_COMPLETED,
      completedAt: result.completedAt,
      distanceMeters: result.distanceMeters,
      durationSeconds: result.durationSeconds,
      finalFare: result.finalFare,
      stateVersion: Date.now(),
    });
    emitToDriver(driverId, 'driver:earnings:updated', {
      rideId: booking.id,
      ledgerId: result.earningLedgerId,
      status: result.earningStatus,
      updatedAt: result.completedAt,
    });
    emitToPassenger(booking.passengerId, 'trip:fare:updated', {
      rideId: booking.id,
      distanceMeters: result.distanceMeters,
      durationSeconds: result.durationSeconds,
      fareBreakdown: result.fareBreakdown,
    });
    emitToRide(booking.id, 'trip:fare:updated', {
      rideId: booking.id,
      distanceMeters: result.distanceMeters,
      durationSeconds: result.durationSeconds,
      fareBreakdown: result.fareBreakdown,
    });
    emitAvailabilityChanged({
      driverId,
      availabilityStatus: DriverAvailabilityStatus.AVAILABLE,
      subcityIds: driver
        ? Array.from(
          new Set([
            ...(driver.primarySubcityId ? [driver.primarySubcityId] : []),
            ...driver.subcities.map((s) => s.subcityId),
          ])
        )
        : [],
    });

    return result;
    } catch (err: any) {
      logger.error(
        {
          stage,
          rideId,
          driverId,
          errorName: err?.name,
          prismaCode: err?.code,
          err,
        },
        '[TRIP_COMPLETION] SERVICE_ERROR'
      );
      throw err;
    }
  }

  /**
   * Authoritative trip tracking snapshot for reconnection & live map sync.
   * Strictly enforces passenger/driver ownership or admin access.
   */
  async getTripTrackingState(rideId: string, userId: string, role?: string) {
    const booking = await prisma.booking.findUnique({
      where: { id: rideId },
      include: {
        driver: {
          select: {
            id: true,
            fullName: true,
            profileImage: true,
            rating: true,
            totalTrips: true,
            currentLatitude: true,
            currentLongitude: true,
            lastLocationUpdate: true,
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
        trip: true,
        trackingSession: true,
        fareSnapshot: true,
      },
    });

    if (!booking) {
      throw new Error('RIDE_NOT_FOUND: Ride does not exist');
    }

    const isAdmin = role === 'ADMIN' || role === 'SUPER_ADMIN';
    if (!isAdmin && booking.passengerId !== userId && booking.driverId !== userId) {
      throw new Error('FORBIDDEN: You do not have permission to view tracking for this ride');
    }

    const session = booking.trackingSession;
    const snapshot = booking.fareSnapshot;
    const distanceMeters = session?.officialDistanceMeters ?? booking.trip?.actualDistanceMeters ?? 0;
    const endTime = booking.completedAt?.getTime() || session?.endedAt?.getTime() || Date.now();
    const startTime = booking.startedAt?.getTime() || session?.startedAt?.getTime() || endTime;
    const durationSeconds =
      booking.trip?.actualDurationSeconds ??
      (booking.startedAt || session?.startedAt ? Math.max(0, Math.round((endTime - startTime) / 1000)) : 0);

    const fareBreakdown = snapshot
      ? fareService.computeFare(
        {
          baseFare: Number(snapshot.baseFare),
          perKilometreRate: Number(snapshot.perKilometreRate),
          perMinuteRate: Number(snapshot.perMinuteRate),
          minimumFare: Number(snapshot.minimumFare),
          currency: snapshot.currency,
        },
        distanceMeters,
        durationSeconds
      )
      : null;

    // Fetch bounded recent valid GPS trail for map route rendering (avoid full history load)
    const recentSamples = session
      ? await prisma.tripLocationSample.findMany({
        where: {
          trackingSessionId: session.id,
          validationStatus: LocationValidationStatus.VALID,
        },
        orderBy: { sequenceNumber: 'desc' },
        take: 60,
        select: {
          latitude: true,
          longitude: true,
          deviceTimestamp: true,
        },
      })
      : [];

    const latestLat = session?.lastLatitude ?? booking.driver?.currentLatitude ?? null;
    const latestLon = session?.lastLongitude ?? booking.driver?.currentLongitude ?? null;

    return {
      rideId: booking.id,
      tripId: booking.trip?.id || null,
      bookingReference: booking.bookingReference,
      status: booking.bookingStatus,
      tripStatus: booking.trip?.tripStatus || null,
      startedAt: (booking.startedAt || session?.startedAt)?.toISOString() || null,
      completedAt: (booking.completedAt || session?.endedAt)?.toISOString() || null,
      distanceMeters,
      durationSeconds,
      trackingQuality: session?.trackingQuality || 'GOOD',
      latestLocation:
        latestLat !== null && latestLon !== null
          ? {
            latitude: latestLat,
            longitude: latestLon,
            updatedAt: (session?.lastValidLocationAt || booking.driver?.lastLocationUpdate || new Date()).toISOString(),
          }
          : null,
      startLocation:
        booking.trip?.startLatitude !== null && booking.trip?.startLatitude !== undefined && booking.trip?.startLongitude !== null && booking.trip?.startLongitude !== undefined
          ? { latitude: booking.trip.startLatitude, longitude: booking.trip.startLongitude }
          : null,
      endLocation:
        booking.trip?.endLatitude !== null && booking.trip?.endLatitude !== undefined && booking.trip?.endLongitude !== null && booking.trip?.endLongitude !== undefined
          ? { latitude: booking.trip.endLatitude, longitude: booking.trip.endLongitude }
          : null,
      trail: recentSamples
        .reverse()
        .map((s) => ({ latitude: s.latitude, longitude: s.longitude })),
      pickupLocation: booking.pickupLocation,
      destinationLocation: booking.destinationLocation,
      pickupLatitude: booking.pickupLatitude ?? null,
      pickupLongitude: booking.pickupLongitude ?? null,
      destinationLatitude: booking.destinationLatitude ?? null,
      destinationLongitude: booking.destinationLongitude ?? null,
      fareBreakdown,
      stateVersion: Date.now(),
      driver: booking.driver
        ? {
          id: booking.driver.id,
          fullName: booking.driver.fullName,
          profileImage: booking.driver.profileImage,
          rating: booking.driver.rating,
          totalTrips: booking.driver.totalTrips,
        }
        : null,
      vehicle: booking.vehicle || null,
    };
  }

  /**
   * Calculates road route for an authorized trip participant using OpenRouteService.
   * Keeps planned road route distance/duration strictly separate from actual GPS distance/fare.
   */
  async getTripRoute(
    rideId: string,
    userId: string,
    role?: string,
    overrides?: {
      startLatitude?: number;
      startLongitude?: number;
      endLatitude?: number;
      endLongitude?: number;
    }
  ) {
    const booking = await prisma.booking.findUnique({
      where: { id: rideId },
      include: {
        trackingSession: true,
        trip: true,
      },
    });

    if (!booking) {
      throw new AppError('Ride does not exist.', 404, 'RIDE_NOT_FOUND');
    }

    const isAdmin = role === 'ADMIN' || role === 'SUPER_ADMIN';
    if (!isAdmin && booking.passengerId !== userId && booking.driverId !== userId) {
      throw new AppError('You do not have permission to access routing for this ride.', 403, 'FORBIDDEN');
    }

    const startLat =
      booking.trackingSession?.lastLatitude ??
      (isValidRouteCoordinate(overrides?.startLatitude, overrides?.startLongitude)
        ? overrides!.startLatitude
        : undefined) ??
      booking.trip?.startLatitude ??
      booking.pickupLatitude;

    const startLon =
      booking.trackingSession?.lastLongitude ??
      (isValidRouteCoordinate(overrides?.startLatitude, overrides?.startLongitude)
        ? overrides!.startLongitude
        : undefined) ??
      booking.trip?.startLongitude ??
      booking.pickupLongitude;

    const endLat =
      (isValidRouteCoordinate(overrides?.endLatitude, overrides?.endLongitude)
        ? overrides!.endLatitude
        : undefined) ??
      booking.trip?.endLatitude ??
      booking.destinationLatitude;

    const endLon =
      (isValidRouteCoordinate(overrides?.endLatitude, overrides?.endLongitude)
        ? overrides!.endLongitude
        : undefined) ??
      booking.trip?.endLongitude ??
      booking.destinationLongitude;

    if (!isValidRouteCoordinate(startLat, startLon) || !isValidRouteCoordinate(endLat, endLon)) {
      throw new AppError(
        'Valid origin and destination coordinates are not available for this trip yet.',
        400,
        'INVALID_COORDINATES'
      );
    }

    const route = await orsRoutingService.getDrivingRoute({
      startLatitude: startLat,
      startLongitude: startLon,
      endLatitude: endLat,
      endLongitude: endLon,
    });

    const endTime = booking.completedAt?.getTime() || booking.trackingSession?.endedAt?.getTime() || Date.now();
    const startTime = booking.startedAt?.getTime() || booking.trackingSession?.startedAt?.getTime() || endTime;
    const actualDurationSeconds =
      booking.trip?.actualDurationSeconds ??
      (booking.startedAt || booking.trackingSession?.startedAt
        ? Math.max(0, Math.round((endTime - startTime) / 1000))
        : 0);

    return {
      rideId: booking.id,
      provider: route.provider,
      coordinates: route.coordinates,
      plannedDistanceMeters: route.plannedDistanceMeters,
      estimatedDurationSeconds: route.estimatedDurationSeconds,
      actualDistanceMeters:
        booking.trackingSession?.officialDistanceMeters ?? booking.trip?.actualDistanceMeters ?? 0,
      actualDurationSeconds,
      cached: route.cached,
    };
  }

  /**
   * Calculates a planned road route & fare estimate between pickup and destination
   * before booking creation (used on the Passenger booking screen).
   */
  async calculatePreviewRoute(params: {
    startLatitude: number;
    startLongitude: number;
    endLatitude: number;
    endLongitude: number;
    vehicleType?: VehicleType | string;
  }) {
    const route = await orsRoutingService.getDrivingRoute({
      startLatitude: params.startLatitude,
      startLongitude: params.startLongitude,
      endLatitude: params.endLatitude,
      endLongitude: params.endLongitude,
    });

    const vType =
      params.vehicleType && Object.values(VehicleType).includes(params.vehicleType as VehicleType)
        ? (params.vehicleType as VehicleType)
        : VehicleType.STANDARD_SEDAN;

    const rates = await fareService.getActiveFareConfig(vType);
    const estimatedFareBreakdown = fareService.computeFare(
      rates,
      route.plannedDistanceMeters,
      route.estimatedDurationSeconds
    );

    return {
      provider: route.provider,
      coordinates: route.coordinates,
      plannedDistanceMeters: route.plannedDistanceMeters,
      estimatedDurationSeconds: route.estimatedDurationSeconds,
      estimatedFareBreakdown,
      cached: route.cached,
    };
  }

  /**
   * Helper to fetch finalized receipt details
   */
  async getCompletedRideReceipt(rideId: string, userId?: string, role?: string) {
    const receipt = await prisma.booking.findUnique({
      where: { id: rideId },
      include: {
        driver: {
          select: {
            id: true,
            fullName: true,
            profileImage: true,
            rating: true,
          },
        },
        vehicle: true,
        fareSnapshot: true,
        trip: true,
        trackingSession: true,
      },
    });
    if (!receipt) return null;
    if (userId && role !== 'ADMIN' && role !== 'SUPER_ADMIN') {
      if (receipt.passengerId !== userId && receipt.driverId !== userId) {
        throw new Error('FORBIDDEN: You do not have permission to view this trip receipt');
      }
    }
    return receipt;
  }
}

export const tripService = new TripService();
