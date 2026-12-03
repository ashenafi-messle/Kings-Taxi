import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BookingStatus } from '@prisma/client';

const { mockPrisma, mockEmitAdmin, mockAudit } = vi.hoisted(() => ({
  mockPrisma: {
    booking: {
      count: vi.fn(),
      findMany: vi.fn(),
      findUnique: vi.fn(),
    },
    tripLocationSample: {
      findMany: vi.fn(),
    },
    driver: {
      findFirst: vi.fn(),
      update: vi.fn(),
    },
    $transaction: vi.fn(),
  },
  mockEmitAdmin: vi.fn(),
  mockAudit: {
    record: vi.fn(),
  },
}));

vi.mock('../../src/core/database/prisma', () => ({
  prisma: mockPrisma,
}));

vi.mock('../../src/core/audit/audit.service', () => ({
  auditService: mockAudit,
}));

import {
  adminLiveRidesService,
  computeLocationFreshness,
  isValidGpsCoordinate,
} from '../../src/modules/trips/adminLiveRides.service';
import {
  ADMIN_LIVE_RIDES_ROOM,
  emitToAdminLiveRides,
  registerRideSocketConnection,
  setRideSocketServer,
} from '../../src/modules/realtime/rideSocket';

describe('Super Admin Live Ride Monitor Backend', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('validates GPS coordinates and computes freshness accurately', () => {
    expect(isValidGpsCoordinate(12.6074, 37.4589)).toBe(true);
    expect(isValidGpsCoordinate(0, 0)).toBe(false);
    expect(isValidGpsCoordinate(Number.NaN, 37.45)).toBe(false);
    expect(isValidGpsCoordinate(95, 37.45)).toBe(false);

    expect(computeLocationFreshness(null, 'GOOD', false)).toBe('NO_GPS_YET');
    expect(computeLocationFreshness(new Date().toISOString(), 'GOOD', true)).toBe('LIVE');
    expect(
      computeLocationFreshness(new Date(Date.now() - 45_000).toISOString(), 'GOOD', true)
    ).toBe('STALE');
    expect(
      computeLocationFreshness(new Date(Date.now() - 180_000).toISOString(), 'GOOD', true)
    ).toBe('UNAVAILABLE');
    expect(
      computeLocationFreshness(new Date().toISOString(), 'INTERRUPTED', true)
    ).toBe('UNAVAILABLE');
  });

  it('returns multiple active TRIP_STARTED rides with bounded trails and no sensitive fields', async () => {
    const now = new Date();
    mockPrisma.booking.count.mockResolvedValue(2);
    mockPrisma.booking.findMany.mockResolvedValue([
      {
        id: 'ride-1',
        bookingReference: 'KT-101',
        bookingStatus: BookingStatus.TRIP_STARTED,
        pickupLocation: 'Maraki Campus',
        pickupLatitude: 12.6074,
        pickupLongitude: 37.4589,
        destinationLocation: 'Fasil Ghebbi',
        destinationLatitude: 12.608,
        destinationLongitude: 37.469,
        estimatedDistanceMeters: 3000,
        estimatedDurationSeconds: 600,
        estimatedFare: 150,
        currency: 'ETB',
        passengerContactPhone: '0911000001',
        startedAt: now,
        createdAt: now,
        updatedAt: now,
        subcity: { id: 'sub-1', name: 'Maraki', slug: 'maraki' },
        driver: {
          id: 'drv-1',
          fullName: 'Dawit Haile',
          phone: '0911223344',
          profileImage: 'https://res.cloudinary.com/demo/image/upload/drv1.jpg',
          rating: 4.9,
          currentLatitude: 12.609,
          currentLongitude: 37.461,
          lastLocationUpdate: now,
        },
        passenger: { id: 'pas-1', fullName: 'Selam', phone: '0911000001' },
        vehicle: {
          id: 'veh-1',
          plateNumber: '3-A12345',
          make: 'Toyota',
          vehicleModel: 'Corolla',
          vehicleColor: 'Silver',
          vehicleType: 'STANDARD_SEDAN',
        },
        trackingSession: {
          id: 'sess-1',
          status: 'ACTIVE',
          trackingQuality: 'GOOD',
          officialDistanceMeters: 520,
          lastLatitude: 12.609,
          lastLongitude: 37.461,
          lastValidLocationAt: now,
          startedAt: now,
        },
        trip: { id: 'trip-1', tripStatus: 'IN_TRANSIT', startedAt: now },
        fareSnapshot: {
          baseFare: 100,
          perKilometreRate: 25,
          perMinuteRate: 2,
          minimumFare: 50,
          currency: 'ETB',
        },
      },
      {
        id: 'ride-2',
        bookingReference: 'KT-102',
        bookingStatus: BookingStatus.TRIP_STARTED,
        pickupLocation: 'Azezo',
        pickupLatitude: 12.535,
        pickupLongitude: 37.435,
        destinationLocation: 'Piasa',
        destinationLatitude: 12.608,
        destinationLongitude: 37.464,
        estimatedDistanceMeters: 7500,
        estimatedDurationSeconds: 1200,
        estimatedFare: 280,
        currency: 'ETB',
        passengerContactPhone: '0911000002',
        startedAt: now,
        createdAt: now,
        updatedAt: now,
        subcity: { id: 'sub-2', name: 'Azezo', slug: 'azezo' },
        driver: {
          id: 'drv-2',
          fullName: 'Abebe Kebede',
          phone: '0911556677',
          profileImage: null,
          rating: 4.8,
          currentLatitude: null,
          currentLongitude: null,
          lastLocationUpdate: null,
        },
        passenger: { id: 'pas-2', fullName: 'Yonas', phone: '0911000002' },
        vehicle: {
          id: 'veh-2',
          plateNumber: '3-A99881',
          make: 'Hyundai',
          vehicleModel: 'Elantra',
          vehicleColor: 'White',
          vehicleType: 'STANDARD_SEDAN',
        },
        trackingSession: null,
        trip: { id: 'trip-2', tripStatus: 'IN_TRANSIT', startedAt: now },
        fareSnapshot: null,
      },
    ]);

    mockPrisma.tripLocationSample.findMany.mockResolvedValue([
      {
        trackingSessionId: 'sess-1',
        latitude: 12.609,
        longitude: 37.461,
        speed: 10,
        heading: 90,
        deviceTimestamp: now,
      },
    ]);

    const snapshot = await adminLiveRidesService.getLiveRidesSnapshot(
      { page: 1, limit: 50 },
      { actorId: 'admin-1' }
    );

    expect(snapshot.rides).toHaveLength(2);
    expect(snapshot.rides[0].rideId).toBe('ride-1');
    expect(snapshot.rides[0].locationFreshness).toBe('LIVE');
    expect(snapshot.rides[0].latestLocation?.latitude).toBe(12.609);
    expect(snapshot.rides[0].trail).toHaveLength(1);
    expect((snapshot.rides[0].driver as any).passwordHash).toBeUndefined();

    // Second ride without GPS yet returns null latestLocation and NO_GPS_YET (never fabricated)
    expect(snapshot.rides[1].rideId).toBe('ride-2');
    expect(snapshot.rides[1].latestLocation).toBeNull();
    expect(snapshot.rides[1].locationFreshness).toBe('NO_GPS_YET');
    expect(mockAudit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'ADMIN_LIVE_RIDES_VIEWED', actorId: 'admin-1' })
    );
  });

  it('authorizes SUPER_ADMIN socket room join and rejects PASSENGER/DRIVER sockets', async () => {
    const handlersAdmin = new Map<string, Function>();
    const adminSocket: any = {
      id: 'sock-admin',
      on: (ev: string, fn: Function) => handlersAdmin.set(ev, fn),
      join: vi.fn(async () => undefined),
      leave: vi.fn(async () => undefined),
      emit: vi.fn(),
    };

    await registerRideSocketConnection(adminSocket, {
      sub: 'admin-1',
      role: 'SUPER_ADMIN',
    } as any);

    const ackAdmin = vi.fn();
    await handlersAdmin.get('admin:live-rides:join')?.(ackAdmin);
    expect(adminSocket.join).toHaveBeenCalledWith(ADMIN_LIVE_RIDES_ROOM);
    expect(ackAdmin).toHaveBeenCalledWith(
      expect.objectContaining({ ok: true, room: ADMIN_LIVE_RIDES_ROOM })
    );

    const handlersPassenger = new Map<string, Function>();
    const passengerSocket: any = {
      id: 'sock-pas',
      on: (ev: string, fn: Function) => handlersPassenger.set(ev, fn),
      join: vi.fn(async () => undefined),
      leave: vi.fn(async () => undefined),
      emit: vi.fn(),
    };

    await registerRideSocketConnection(passengerSocket, {
      sub: 'pas-1',
      role: 'PASSENGER',
    } as any);

    const ackPassenger = vi.fn();
    await handlersPassenger.get('admin:live-rides:join')?.(ackPassenger);
    expect(passengerSocket.join).not.toHaveBeenCalledWith(ADMIN_LIVE_RIDES_ROOM);
    expect(ackPassenger).toHaveBeenCalledWith({ ok: false, error: 'FORBIDDEN' });

    const toMock = vi.fn(() => ({ emit: mockEmitAdmin }));
    setRideSocketServer({ to: toMock } as any);
    emitToAdminLiveRides('liveRide:started', { rideId: 'ride-1' });
    expect(toMock).toHaveBeenCalledWith(ADMIN_LIVE_RIDES_ROOM);
    expect(mockEmitAdmin).toHaveBeenCalledWith('liveRide:started', { rideId: 'ride-1' });
  });
});
