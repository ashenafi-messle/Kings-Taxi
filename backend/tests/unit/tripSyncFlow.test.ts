import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  AccountStatus,
  BookingStatus,
  DriverVerificationStatus,
  TripStatus,
  VehicleType,
} from '@prisma/client';

const { mockPrisma, mockIo, mockRoomEmit, mockTripState } = vi.hoisted(() => {
  const roomEmit = vi.fn();
  const io = {
    to: vi.fn(() => ({ emit: roomEmit })),
    emit: vi.fn(),
  };

  const tripState = {
    rideId: '11111111-1111-4111-8111-111111111111',
    status: 'TRIP_STARTED',
    tripStatus: 'IN_TRANSIT',
    distanceMeters: 250,
    durationSeconds: 45,
    latestLocation: { latitude: 12.608, longitude: 37.46, updatedAt: new Date().toISOString() },
    trail: [{ latitude: 12.608, longitude: 37.46 }],
  };

  const mock: any = {
    booking: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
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
    },
    tripTrackingSession: {
      upsert: vi.fn(),
    },
    tripLocationSample: {
      create: vi.fn(),
      findMany: vi.fn().mockResolvedValue([]),
    },
    trip: {
      upsert: vi.fn(),
    },
    auditLog: {
      create: vi.fn(),
    },
  };
  mock.$transaction = vi.fn(async (arg: any) => {
    if (typeof arg === 'function') return arg(mock);
    return Promise.all(arg);
  });

  return { mockPrisma: mock, mockIo: io, mockRoomEmit: roomEmit, mockTripState: tripState };
});

vi.mock('../../src/core/database/prisma', () => ({
  prisma: mockPrisma,
}));

vi.mock('../../src/config/env', () => ({
  env: {
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    ORS_API_KEY: 'test-key',
    ORS_BASE_URL: 'https://api.heigit.org/openrouteservice/v2',
    MAP_STYLE_URL: 'https://tiles.openfreemap.org/styles/liberty',
  },
}));

import { registerRideSocketConnection, setRideSocketServer } from '../../src/modules/realtime/rideSocket';
import { TripService } from '../../src/modules/trips/trip.service';
import { RideRequestService } from '../../src/modules/rides/rideRequest.service';

describe('Driver/Passenger Live Trip Tracking Synchronization', () => {
  const tripService = new TripService();
  const rideRequestService = new RideRequestService();

  beforeEach(() => {
    vi.clearAllMocks();
    setRideSocketServer(mockIo as any);
  });

  it('authorizes ride:join for booking passenger, rejects unauthorized users, and emits trip:tracking:sync', async () => {
    const handlers: Record<string, (...args: any[]) => Promise<void> | void> = {};
    const mockSocket: any = {
      id: 'sock-pass-1',
      join: vi.fn(),
      leave: vi.fn(),
      emit: vi.fn(),
      on: vi.fn((event: string, cb: (...args: any[]) => void) => {
        handlers[event] = cb;
      }),
    };

    await registerRideSocketConnection(mockSocket, { sub: 'pass-1', role: 'PASSENGER' } as any);
    expect(mockSocket.join).toHaveBeenCalledWith('passenger:pass-1');

    // Unauthorized ride:join attempt
    mockPrisma.booking.findUnique.mockResolvedValueOnce({
      id: mockTripState.rideId,
      passengerId: 'other-passenger',
      driverId: 'drv-1',
    });
    await handlers['ride:join']({ rideId: mockTripState.rideId });
    expect(mockSocket.emit).toHaveBeenCalledWith('ride:join:error', {
      rideId: mockTripState.rideId,
      code: 'FORBIDDEN',
    });
    expect(mockSocket.join).not.toHaveBeenCalledWith(`ride:${mockTripState.rideId}`);

    // Authorized passenger ride:join attempt
    mockPrisma.booking.findUnique
      .mockResolvedValueOnce({
        id: mockTripState.rideId,
        passengerId: 'pass-1',
        driverId: 'drv-1',
      })
      .mockResolvedValueOnce({
        id: mockTripState.rideId,
        passengerId: 'pass-1',
        driverId: 'drv-1',
        bookingReference: 'KT-SYNC-1',
        bookingStatus: BookingStatus.TRIP_STARTED,
        startedAt: new Date(),
        completedAt: null,
        pickupLocation: 'Maraki',
        destinationLocation: 'Fasil Ghebbi',
        pickupLatitude: 12.6074,
        pickupLongitude: 37.4589,
        destinationLatitude: 12.615,
        destinationLongitude: 37.469,
        driver: {
          id: 'drv-1',
          fullName: 'Abebe',
          profileImage: null,
          rating: 4.9,
          totalTrips: 12,
          currentLatitude: 12.608,
          currentLongitude: 37.46,
          lastLocationUpdate: new Date(),
        },
        vehicle: null,
        trip: { id: 'trip-1', tripStatus: TripStatus.IN_TRANSIT, actualDistanceMeters: 250, actualDurationSeconds: 45 },
        trackingSession: { id: 'sess-1', officialDistanceMeters: 250, lastLatitude: 12.608, lastLongitude: 37.46, startedAt: new Date() },
        fareSnapshot: null,
      });

    await handlers['ride:join']({ rideId: mockTripState.rideId });
    expect(mockSocket.join).toHaveBeenCalledWith(`ride:${mockTripState.rideId}`);
    expect(mockSocket.emit).toHaveBeenCalledWith('ride:joined', {
      rideId: mockTripState.rideId,
      room: `ride:${mockTripState.rideId}`,
    });
    expect(mockSocket.emit).toHaveBeenCalledWith(
      'trip:tracking:sync',
      expect.objectContaining({
        rideId: mockTripState.rideId,
        status: BookingStatus.TRIP_STARTED,
        tripStatus: TripStatus.IN_TRANSIT,
      })
    );
  });

  it('broadcasts trip:started and trip:state:updated to passenger, driver, and ride room on startTrip', async () => {
    const rideId = mockTripState.rideId;
    mockPrisma.booking.findUnique
      .mockResolvedValueOnce({
        id: rideId,
        bookingReference: 'KT-SYNC-1',
        passengerId: 'pass-1',
        driverId: 'drv-1',
        vehicleId: 'veh-1',
        bookingStatus: BookingStatus.DRIVER_ASSIGNED,
        pickupLocation: 'Maraki',
        destinationLocation: 'Fasil Ghebbi',
        pickupLatitude: 12.6074,
        pickupLongitude: 37.4589,
        destinationLatitude: 12.615,
        destinationLongitude: 37.469,
        vehicle: { vehicleType: VehicleType.STANDARD_SEDAN },
        trip: null,
        trackingSession: null,
        subcity: { id: 'sub-1', name: 'Maraki' },
      })
      .mockResolvedValueOnce({
        id: rideId,
        bookingReference: 'KT-SYNC-1',
        passengerId: 'pass-1',
        driverId: 'drv-1',
        bookingStatus: BookingStatus.TRIP_STARTED,
        trip: { id: 'trip-1', tripStatus: TripStatus.IN_TRANSIT },
        driver: { id: 'drv-1', fullName: 'Abebe', profileImage: null, rating: 4.9 },
        vehicle: { plateNumber: '3-A12345', make: 'Toyota', vehicleModel: 'Corolla', vehicleColor: 'White', vehicleType: VehicleType.STANDARD_SEDAN },
      });

    mockPrisma.driver.findFirst.mockResolvedValue({
      id: 'drv-1',
      accountStatus: AccountStatus.ACTIVE,
      verificationStatus: DriverVerificationStatus.APPROVED,
      primarySubcityId: 'sub-1',
      subcities: [{ subcityId: 'sub-1' }],
    });
    mockPrisma.vehicleFareConfiguration.findFirst.mockResolvedValue(null);
    mockPrisma.tripTrackingSession.upsert.mockResolvedValue({ id: 'sess-1' });
    mockPrisma.booking.update.mockResolvedValue({});
    mockPrisma.trip.upsert.mockResolvedValue({ id: 'trip-1' });
    mockPrisma.driver.update.mockResolvedValue({});

    await tripService.startJourney(rideId, 'drv-1', { latitude: 12.6075, longitude: 37.459, accuracy: 8 });

    expect(mockIo.to).toHaveBeenCalledWith('passenger:pass-1');
    expect(mockIo.to).toHaveBeenCalledWith('driver:drv-1');
    expect(mockIo.to).toHaveBeenCalledWith(`ride:${rideId}`);
    expect(mockRoomEmit).toHaveBeenCalledWith(
      'trip:started',
      expect.objectContaining({
        rideId,
        tripId: 'trip-1',
        status: BookingStatus.TRIP_STARTED,
        tripStatus: TripStatus.IN_TRANSIT,
      })
    );
    expect(mockRoomEmit).toHaveBeenCalledWith(
      'trip:state:updated',
      expect.objectContaining({
        rideId,
        status: BookingStatus.TRIP_STARTED,
      })
    );
  });

  it('includes bookingStatus, status, and driver object in getPassengerRequestById DTO', async () => {
    mockPrisma.booking.findFirst.mockResolvedValue({
      id: mockTripState.rideId,
      bookingReference: 'KT-SYNC-1',
      bookingStatus: BookingStatus.TRIP_STARTED,
      passengerId: 'pass-1',
      driverId: 'drv-1',
      subcityId: 'sub-1',
      passengerContactPhone: '+251911000000',
      pickupLocation: 'Maraki',
      destinationLocation: 'Fasil Ghebbi',
      pickupLatitude: 12.6074,
      pickupLongitude: 37.4589,
      destinationLatitude: 12.615,
      destinationLongitude: 37.469,
      createdAt: new Date(),
      startedAt: new Date(),
      completedAt: null,
      expiresAt: null,
      acceptedAt: new Date(),
      rejectedAt: null,
      cancelledAt: null,
      passenger: { id: 'pass-1', fullName: 'Selam', profileImage: null },
      driver: { id: 'drv-1', fullName: 'Abebe', profileImage: null, rating: 4.9 },
      vehicle: { plateNumber: '3-A12345', make: 'Toyota', vehicleModel: 'Corolla', vehicleColor: 'White', vehicleType: VehicleType.STANDARD_SEDAN },
      subcity: { id: 'sub-1', name: 'Maraki', slug: 'maraki' },
    });

    const dto = await rideRequestService.getPassengerRequestById('pass-1', mockTripState.rideId);
    expect(dto.status).toBe(BookingStatus.TRIP_STARTED);
    expect(dto.bookingStatus).toBe(BookingStatus.TRIP_STARTED);
    expect(dto.driver?.fullName).toBe('Abebe');
    expect(dto.startedAt).toBeTruthy();
  });

  it('returns consistent fareBreakdown contract on idempotent repeat completeJourney', async () => {
    const startedAt = new Date(Date.now() - 180_000);
    const completedAt = new Date();
    mockPrisma.booking.findUnique.mockResolvedValueOnce({
      id: mockTripState.rideId,
      bookingReference: 'KT-SYNC-1',
      passengerId: 'pass-1',
      driverId: 'drv-1',
      bookingStatus: BookingStatus.TRIP_COMPLETED,
      startedAt,
      completedAt,
      finalFare: 185,
      trackingSession: {
        officialDistanceMeters: 1500,
        startedAt,
        endedAt: completedAt,
        lastLatitude: 12.615,
        lastLongitude: 37.469,
      },
      fareSnapshot: {
        baseFare: 100,
        perKilometreRate: 30,
        perMinuteRate: 5,
        minimumFare: 100,
        currency: 'ETB',
        actualDistanceMeters: 1500,
        durationSeconds: 180,
      },
      trip: {
        id: 'trip-1',
        actualDistanceMeters: 1500,
        actualDurationSeconds: 180,
        endLatitude: 12.615,
        endLongitude: 37.469,
      },
      vehicle: { vehicleType: VehicleType.STANDARD_SEDAN },
      payment: null,
    });
    mockPrisma.driver.findFirst.mockResolvedValueOnce({
      id: 'drv-1',
      subcities: [{ subcityId: 'sub-1' }],
    });

    const result: any = await tripService.completeJourney(mockTripState.rideId, 'drv-1');
    expect(result.idempotent).toBe(true);
    expect(result.distanceMeters).toBe(1500);
    expect(result.durationSeconds).toBe(180);
    expect(result.completedAt).toBe(completedAt.toISOString());
    expect(result.fareBreakdown).toBeDefined();
    expect(result.fareBreakdown.totalFare).toBe(185);
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });
});
