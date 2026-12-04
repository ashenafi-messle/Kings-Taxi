import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BookingStatus, PaymentMethod, PaymentStatus } from '@prisma/client';

const { mockPrisma, mockAudit } = vi.hoisted(() => ({
  mockPrisma: {
    $transaction: vi.fn((operations: unknown[]) => Promise.all(operations as Promise<unknown>[])),
    booking: {
      count: vi.fn(),
      findMany: vi.fn(),
      findFirst: vi.fn(),
      groupBy: vi.fn(),
    },
    payment: {
      aggregate: vi.fn(),
    },
  },
  mockAudit: { record: vi.fn() },
}));

vi.mock('../../src/core/database/prisma', () => ({ prisma: mockPrisma }));
vi.mock('../../src/core/audit/audit.service', () => ({ auditService: mockAudit }));

import { adminRideHistoryService } from '../../src/modules/trips/adminRideHistory.service';

const completedRide = {
  id: '11111111-1111-4111-8111-111111111111',
  bookingReference: 'KT-HISTORY-1',
  bookingStatus: BookingStatus.TRIP_COMPLETED,
  passengerId: 'pas-1',
  passengerContactPhone: '0911000001',
  driverId: 'drv-1',
  vehicleId: 'veh-1',
  pickupLocation: 'Maraki',
  destinationLocation: 'Fasil',
  pickupLatitude: 12.6074,
  pickupLongitude: 37.4589,
  destinationLatitude: 12.608,
  destinationLongitude: 37.469,
  subcityId: 'sub-1',
  estimatedDistanceMeters: 3000,
  estimatedDurationSeconds: 600,
  estimatedFare: 150,
  finalFare: 172.5,
  currency: 'ETB',
  acceptedAt: new Date('2026-12-01T08:00:00Z'),
  startedAt: new Date('2026-12-01T08:05:00Z'),
  completedAt: new Date('2026-12-01T08:15:00Z'),
  cancelledAt: null,
  cancelledBy: null,
  cancellationReason: null,
  rejectedAt: null,
  rejectionReason: null,
  expiresAt: null,
  createdAt: new Date('2026-12-01T07:55:00Z'),
  updatedAt: new Date('2026-12-01T08:15:00Z'),
  passenger: { id: 'pas-1', fullName: 'Selam', phoneNumber: '0911000001', profileImage: null },
  driver: { id: 'drv-1', fullName: 'Dawit', phoneNumber: '0911223344', profileImage: null, rating: 4.9 },
  vehicle: { id: 'veh-1', plateNumber: '3-A12345', make: 'Toyota', vehicleModel: 'Corolla', vehicleColor: 'Silver', vehicleType: 'STANDARD_SEDAN' },
  subcity: { id: 'sub-1', name: 'Maraki', slug: 'maraki' },
  trip: { id: 'trip-1', startedAt: new Date('2026-12-01T08:05:00Z'), completedAt: new Date('2026-12-01T08:15:00Z'), actualDistanceMeters: 2500, actualDurationSeconds: 600, fareAmount: 172.5 },
  payment: { id: 'pay-1', amount: 172.5, currency: 'ETB', paymentMethod: PaymentMethod.CASH, paymentStatus: PaymentStatus.SUCCESS, transactionReference: 'TX-1', gatewayReference: null, paidAt: new Date('2026-12-01T08:16:00Z') },
  fareSnapshot: { finalFare: 172.5, actualDistanceMeters: 2500, durationSeconds: 600, currency: 'ETB' },
};

describe('Super Admin Ride History', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns terminal ride history without GPS samples or sensitive fields', async () => {
    mockPrisma.booking.count.mockResolvedValue(1);
    mockPrisma.booking.findMany.mockResolvedValue([completedRide]);

    const result = await adminRideHistoryService.list(
      { page: 1, limit: 25, status: 'ALL', sortBy: 'createdAt', sortOrder: 'desc' },
      { actorId: 'admin-1' }
    );

    expect(result.rides).toHaveLength(1);
    expect(result.rides[0].rideReference).toBe('KT-HISTORY-1');
    expect(result.rides[0].status).toBe('COMPLETED');
    expect(result.rides[0].distanceKm).toBe(2.5);
    expect(result.rides[0].recordedRoute).toEqual([]);
    expect((result.rides[0] as any).passengerPasswordHash).toBeUndefined();
    expect(mockPrisma.booking.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        take: 25,
        skip: 0,
      })
    );
    expect(mockAudit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'ADMIN_RIDE_HISTORY_VIEWED', actorId: 'admin-1' })
    );
  });

  it('applies status, search, date, and subcity filters in the Prisma query', async () => {
    mockPrisma.booking.count.mockResolvedValue(0);
    mockPrisma.booking.findMany.mockResolvedValue([]);
    const fromDate = new Date('2026-12-01T00:00:00Z');
    const toDate = new Date('2026-12-02T00:00:00Z');

    await adminRideHistoryService.list(
      {
        page: 2,
        limit: 10,
        status: 'CANCELLED',
        search: 'Selam',
        subcityId: 'sub-1',
        fromDate,
        toDate,
        sortBy: 'createdAt',
        sortOrder: 'desc',
      },
      {}
    );

    const call = mockPrisma.booking.findMany.mock.calls[0][0];
    expect(call.skip).toBe(10);
    expect(call.take).toBe(10);
    expect(JSON.stringify(call.where)).toContain('CANCELLED');
    expect(JSON.stringify(call.where)).toContain('Selam');
    expect(JSON.stringify(call.where)).toContain('sub-1');
  });

  it('gets a ride by ID or reference and returns null for unknown rides', async () => {
    mockPrisma.booking.findFirst.mockResolvedValue(completedRide);
    expect((await adminRideHistoryService.getDetail('11111111-1111-4111-8111-111111111111', {}))?.rideReference).toBe('KT-HISTORY-1');
    mockPrisma.booking.findFirst.mockResolvedValue(null);
    expect(await adminRideHistoryService.getDetail('missing', {})).toBeNull();
  });

  it('summarizes terminal statuses and successful payments only', async () => {
    mockPrisma.booking.count.mockResolvedValue(4);
    mockPrisma.booking.groupBy.mockResolvedValue([
      { bookingStatus: BookingStatus.TRIP_COMPLETED, _count: { _all: 2 } },
      { bookingStatus: BookingStatus.CANCELLED, _count: { _all: 1 } },
      { bookingStatus: BookingStatus.EXPIRED, _count: { _all: 1 } },
    ]);
    mockPrisma.payment.aggregate.mockResolvedValue({ _sum: { amount: 345 } });

    const summary = await adminRideHistoryService.getSummary({
      page: 1,
      limit: 25,
      status: 'ALL',
      sortBy: 'createdAt',
      sortOrder: 'desc',
    });

    expect(summary).toEqual({
      total: 4,
      completed: 2,
      cancelled: 1,
      rejected: 0,
      expired: 1,
      collectedAmount: 345,
    });
  });
});
