import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  AccountStatus,
  BookingStatus,
  DriverAvailabilityStatus,
  DriverVerificationStatus,
  LocationValidationStatus,
  TrackingSessionStatus,
  TripStatus,
  VehicleType,
} from '@prisma/client';

const { mockPrisma, mockIo, mockRoomEmit } = vi.hoisted(() => {
  const roomEmit = vi.fn();
  const io = {
    to: vi.fn(() => ({ emit: roomEmit })),
    emit: vi.fn(),
  };

  const mock: any = {
    booking: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    driver: {
      findFirst: vi.fn(),
      update: vi.fn(),
    },
    vehicleFareConfiguration: {
      findFirst: vi.fn(),
    },
    tripFareSnapshot: {
      upsert: vi.fn(),
      update: vi.fn(),
    },
    tripTrackingSession: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
      update: vi.fn(),
    },
    tripLocationSample: {
      create: vi.fn(),
      createMany: vi.fn(),
      findMany: vi.fn(),
    },
    trip: {
      upsert: vi.fn(),
    },
    driverEarningLedger: {
      upsert: vi.fn().mockResolvedValue({ id: 'ledger-1', status: 'PENDING' }),
    },
    auditLog: {
      create: vi.fn(),
    },
  };
  mock.$transaction = vi.fn(async (arg: any) => {
    if (typeof arg === 'function') return arg(mock);
    return Promise.all(arg);
  });

  return { mockPrisma: mock, mockIo: io, mockRoomEmit: roomEmit };
});

vi.mock('../../src/core/database/prisma', () => ({
  prisma: mockPrisma,
}));

import { TripService } from '../../src/modules/trips/trip.service';
import { setRideSocketServer } from '../../src/modules/realtime/rideSocket';

const RIDE_ID = '11111111-1111-4111-8111-111111111111';
const DRIVER_ID = '22222222-2222-4222-8222-222222222222';
const OTHER_USER_ID = '33333333-3333-4333-8333-333333333333';
const PASSENGER_ID = '44444444-4444-4444-8444-444444444444';
const SESSION_ID = '55555555-5555-4555-8555-555555555555';
const SNAPSHOT_ID = '66666666-6666-4666-8666-666666666666';

describe('Phase 2: Real GPS Tracking, Trip Start/End & Live Synchronization', () => {
  const tripService = new TripService();

  beforeEach(() => {
    vi.clearAllMocks();
    setRideSocketServer(mockIo as any);
  });

  describe('startJourney', () => {
    it('starts without initial GPS and represents the ride as waiting for GPS', async () => {
      mockPrisma.booking.findUnique
        .mockResolvedValueOnce({
          id: RIDE_ID,
          bookingReference: 'KT-101',
          passengerId: PASSENGER_ID,
          driverId: DRIVER_ID,
          vehicleId: 'veh-1',
          bookingStatus: BookingStatus.DRIVER_ASSIGNED,
          pickupLocation: 'Maraki',
          destinationLocation: 'Fasil',
          pickupLatitude: 12.6074,
          pickupLongitude: 37.4589,
          destinationLatitude: 12.615,
          destinationLongitude: 37.469,
          vehicle: { vehicleType: VehicleType.STANDARD_SEDAN },
          subcity: { id: 'sub-1', name: 'Maraki' },
          trip: null,
          trackingSession: null,
        })
        .mockResolvedValueOnce({
          id: RIDE_ID,
          bookingReference: 'KT-101',
          bookingStatus: BookingStatus.TRIP_STARTED,
          trackingSession: null,
          trip: { id: 'trip-1', tripStatus: TripStatus.IN_TRANSIT },
          driver: { id: DRIVER_ID, fullName: 'Abebe', profileImage: null, rating: 4.9 },
          vehicle: null,
        });
      mockPrisma.driver.findFirst.mockResolvedValue({
        id: DRIVER_ID,
        accountStatus: AccountStatus.ACTIVE,
        verificationStatus: DriverVerificationStatus.APPROVED,
        subcities: [],
      });
      mockPrisma.tripFareSnapshot.upsert.mockResolvedValue({ id: 'fare-1' });
      mockPrisma.tripTrackingSession.upsert.mockResolvedValue({ id: SESSION_ID });
      mockPrisma.booking.update.mockResolvedValue({});
      mockPrisma.trip.upsert.mockResolvedValue({ id: 'trip-1' });
      mockPrisma.driver.update.mockResolvedValue({});
      mockPrisma.auditLog.create.mockResolvedValue({});

      await tripService.startJourney(RIDE_ID, DRIVER_ID, null);

      expect(mockPrisma.tripLocationSample.create).not.toHaveBeenCalled();
      expect(mockRoomEmit).toHaveBeenCalledWith(
        'liveRide:started',
        expect.objectContaining({
          rideId: RIDE_ID,
          latestLocation: null,
          locationFreshness: 'NO_GPS_YET',
        })
      );
    });

    it('rejects invalid GPS coordinates before touching the database', async () => {
      await expect(
        tripService.startJourney(RIDE_ID, DRIVER_ID, { latitude: 150, longitude: 37.45 })
      ).rejects.toThrow(/INVALID_COORDINATES/i);
    });

    it('rejects unauthorized driver attempting to start another driver’s ride', async () => {
      mockPrisma.booking.findUnique.mockResolvedValue({
        id: RIDE_ID,
        driverId: DRIVER_ID,
        bookingStatus: BookingStatus.DRIVER_ASSIGNED,
      });
      mockPrisma.driver.findFirst.mockResolvedValue({
        id: OTHER_USER_ID,
        accountStatus: AccountStatus.ACTIVE,
        verificationStatus: DriverVerificationStatus.APPROVED,
        subcities: [],
      });

      await expect(
        tripService.startJourney(RIDE_ID, OTHER_USER_ID, { latitude: 12.6074, longitude: 37.4589 })
      ).rejects.toThrow(/UNAUTHORIZED_DRIVER/i);
    });

    it('starts trip, locks fare snapshot, records start coords, and emits trip:started', async () => {
      mockPrisma.booking.findUnique
        .mockResolvedValueOnce({
          id: RIDE_ID,
          bookingReference: 'KT-101',
          passengerId: PASSENGER_ID,
          driverId: DRIVER_ID,
          vehicleId: 'veh-1',
          bookingStatus: BookingStatus.DRIVER_ASSIGNED,
          vehicle: { vehicleType: VehicleType.STANDARD_SEDAN },
          subcity: { id: 'sub-1', name: 'Maraki' },
        })
        .mockResolvedValueOnce({
          id: RIDE_ID,
          bookingReference: 'KT-101',
          bookingStatus: BookingStatus.TRIP_STARTED,
          driver: { id: DRIVER_ID, fullName: 'Abebe', profileImage: null, rating: 4.9 },
          vehicle: { plateNumber: '3-A12345', make: 'Toyota', vehicleModel: 'Corolla', vehicleColor: 'Silver', vehicleType: VehicleType.STANDARD_SEDAN },
        });
      mockPrisma.driver.findFirst.mockResolvedValue({
        id: DRIVER_ID,
        accountStatus: AccountStatus.ACTIVE,
        verificationStatus: DriverVerificationStatus.APPROVED,
        primarySubcityId: 'sub-1',
        subcities: [{ subcityId: 'sub-1' }],
      });
      mockPrisma.vehicleFareConfiguration.findFirst.mockResolvedValue(null);
      mockPrisma.tripFareSnapshot.upsert.mockResolvedValue({ id: SNAPSHOT_ID });
      mockPrisma.tripTrackingSession.upsert.mockResolvedValue({ id: SESSION_ID });
      mockPrisma.tripLocationSample.create.mockResolvedValue({});
      mockPrisma.booking.update.mockResolvedValue({});
      mockPrisma.trip.upsert.mockResolvedValue({});
      mockPrisma.driver.update.mockResolvedValue({});
      mockPrisma.auditLog.create.mockResolvedValue({});

      const started = await tripService.startJourney(RIDE_ID, DRIVER_ID, {
        latitude: 12.6074,
        longitude: 37.4589,
        accuracy: 8,
      });

      expect(started?.bookingStatus).toBe(BookingStatus.TRIP_STARTED);
      expect(mockPrisma.trip.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          update: expect.objectContaining({
            tripStatus: TripStatus.IN_TRANSIT,
            startLatitude: 12.6074,
            startLongitude: 37.4589,
          }),
        })
      );
      expect(mockIo.to).toHaveBeenCalledWith(`passenger:${PASSENGER_ID}`);
      expect(mockRoomEmit).toHaveBeenCalledWith(
        'trip:started',
        expect.objectContaining({ rideId: RIDE_ID, status: BookingStatus.TRIP_STARTED })
      );
    });
  });

  describe('ingestLocationSamples', () => {
    it('rejects out-of-range coordinates', async () => {
      await expect(
        tripService.ingestLocationSamples(RIDE_ID, DRIVER_ID, [
          { latitude: -95, longitude: 37.45, accuracy: 10, deviceTimestamp: new Date().toISOString() },
        ])
      ).rejects.toThrow(/INVALID_COORDINATES/i);
    });

    it('filters noisy GPS (>35m accuracy) and stationary jitter (<5m), and broadcasts valid movement', async () => {
      const startedAt = new Date(Date.now() - 120_000);
      mockPrisma.tripTrackingSession.findUnique.mockResolvedValue({
        id: SESSION_ID,
        bookingId: RIDE_ID,
        driverId: DRIVER_ID,
        status: TrackingSessionStatus.ACTIVE,
        startedAt,
        officialDistanceMeters: 0,
        lastLatitude: 12.6074,
        lastLongitude: 37.4589,
        lastValidLocationAt: new Date(Date.now() - 20_000),
        totalSamplesCount: 1,
        trackingQuality: 'GOOD',
      });
      mockPrisma.booking.findUnique.mockResolvedValue({
        id: RIDE_ID,
        passengerId: PASSENGER_ID,
        bookingStatus: BookingStatus.TRIP_STARTED,
        fareSnapshot: {
          baseFare: 100,
          perKilometreRate: 25,
          perMinuteRate: 2,
          minimumFare: 50,
          currency: 'ETB',
        },
      });
      mockPrisma.tripLocationSample.findMany.mockResolvedValue([]);
      mockPrisma.tripLocationSample.createMany.mockResolvedValue({ count: 3 });
      mockPrisma.tripTrackingSession.update.mockResolvedValue({});
      mockPrisma.driver.update.mockResolvedValue({});

      const now = Date.now();
      const t1 = new Date(now - 25_000).toISOString();
      const t2 = new Date(now - 20_000).toISOString();
      const t3 = new Date(now).toISOString();

      const res = await tripService.ingestLocationSamples(RIDE_ID, DRIVER_ID, [
        { latitude: 12.609, longitude: 37.46, accuracy: 80, deviceTimestamp: t1 }, // rejected accuracy
        { latitude: 12.60741, longitude: 37.45891, accuracy: 8, deviceTimestamp: t2 }, // stationary (<5m)
        { latitude: 12.61, longitude: 37.46, accuracy: 6, deviceTimestamp: t3 }, // valid ~310m movement
      ]);

      expect(res.processedCount).toBe(3);
      expect(res.validCount).toBe(2);
      expect(res.totalOfficialDistanceMeters).toBeGreaterThan(200);
      expect(mockPrisma.tripLocationSample.createMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.arrayContaining([
            expect.objectContaining({ validationStatus: LocationValidationStatus.REJECTED_ACCURACY }),
          ]),
        })
      );
      expect(mockRoomEmit).toHaveBeenCalledWith(
        'trip:location:update',
        expect.objectContaining({ rideId: RIDE_ID, distanceMeters: res.totalOfficialDistanceMeters })
      );
      expect(mockRoomEmit).toHaveBeenCalledWith(
        'trip:fare:updated',
        expect.objectContaining({ rideId: RIDE_ID })
      );
    });
  });

  describe('completeJourney & tracking isolation', () => {
    it('prevents duplicate completion and returns existing receipt when already TRIP_COMPLETED', async () => {
      mockPrisma.booking.findUnique.mockResolvedValueOnce({
        id: RIDE_ID,
        driverId: DRIVER_ID,
        passengerId: PASSENGER_ID,
        bookingStatus: BookingStatus.TRIP_COMPLETED,
        finalFare: 175,
      });
      mockPrisma.driver.findFirst.mockResolvedValue({ id: DRIVER_ID, subcities: [] });

      const res = await tripService.completeJourney(RIDE_ID, DRIVER_ID);
      expect((res as any).bookingStatus).toBe(BookingStatus.TRIP_COMPLETED);
      expect(mockPrisma.tripFareSnapshot.update).not.toHaveBeenCalled();
    });

    it('finalizes distance, server duration, fare, driver availability, and emits trip:completed', async () => {
      const startedAt = new Date(Date.now() - 300_000); // 5 mins ago
      mockPrisma.booking.findUnique.mockResolvedValue({
        id: RIDE_ID,
        bookingReference: 'KT-101',
        driverId: DRIVER_ID,
        passengerId: PASSENGER_ID,
        vehicleId: 'veh-1',
        bookingStatus: BookingStatus.TRIP_STARTED,
        trackingSession: {
          id: SESSION_ID,
          startedAt,
          officialDistanceMeters: 2500,
          lastLatitude: 12.615,
          lastLongitude: 37.465,
        },
        fareSnapshot: {
          id: SNAPSHOT_ID,
          baseFare: 100,
          perKilometreRate: 25,
          perMinuteRate: 2,
          minimumFare: 50,
          currency: 'ETB',
        },
        trip: { startLatitude: 12.6074, startLongitude: 37.4589 },
      });
      mockPrisma.driver.findFirst.mockResolvedValue({
        id: DRIVER_ID,
        primarySubcityId: 'sub-1',
        subcities: [{ subcityId: 'sub-1' }],
      });
      mockPrisma.tripTrackingSession.update.mockResolvedValue({});
      mockPrisma.tripFareSnapshot.update.mockResolvedValue({});
      mockPrisma.booking.update.mockResolvedValue({
        id: RIDE_ID,
        bookingStatus: BookingStatus.TRIP_COMPLETED,
      });
      mockPrisma.trip.upsert.mockResolvedValue({});
      mockPrisma.driver.update.mockResolvedValue({});
      mockPrisma.auditLog.create.mockResolvedValue({});

      const result: any = await tripService.completeJourney(RIDE_ID, DRIVER_ID);

      expect(result.distanceMeters).toBe(2500);
      expect(result.durationSeconds).toBeGreaterThanOrEqual(290);
      expect(result.fareBreakdown.totalFare).toBeGreaterThan(100);
      expect(mockPrisma.driver.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            availabilityStatus: DriverAvailabilityStatus.AVAILABLE,
          }),
        })
      );
      expect(mockRoomEmit).toHaveBeenCalledWith(
        'trip:completed',
        expect.objectContaining({
          rideId: RIDE_ID,
          status: BookingStatus.TRIP_COMPLETED,
          distanceMeters: 2500,
        })
      );
    });

    it('forbids unrelated passengers from reading trip tracking state', async () => {
      mockPrisma.booking.findUnique.mockResolvedValue({
        id: RIDE_ID,
        passengerId: PASSENGER_ID,
        driverId: DRIVER_ID,
      });

      await expect(
        tripService.getTripTrackingState(RIDE_ID, OTHER_USER_ID, 'PASSENGER')
      ).rejects.toThrow(/FORBIDDEN/i);
    });
  });
});
