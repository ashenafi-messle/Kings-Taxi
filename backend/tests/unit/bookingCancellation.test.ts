import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockPrisma, mockInventoryService } = vi.hoisted(() => ({
  mockPrisma: {
    hotelBooking: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      updateMany: vi.fn(),
    },
    heritageTourBooking: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      updateMany: vi.fn(),
    },
    $transaction: vi.fn(),
  },
  mockInventoryService: {
    releaseReservation: vi.fn(),
    emitSyncEvents: vi.fn(),
  },
}));

vi.mock('../../src/core/database/prisma', () => ({
  prisma: mockPrisma,
  isDbConnectionError: () => false,
}));

vi.mock('../../src/modules/hospitality/inventory.service', () => ({
  inventoryService: mockInventoryService,
}));

vi.mock('../../src/core/logging/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { hospitalityBookingService } from '../../src/modules/hospitality/booking.service';
import { heritageTourBookingService } from '../../src/modules/heritage/booking.service';

describe('Hotel & Heritage Tour Cancellation Integrity', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.$transaction.mockImplementation(async (cb: any) => cb(mockPrisma));
  });

  it('rejects hotel cancellation for another passenger and prevents cancelling completed stays', async () => {
    mockPrisma.hotelBooking.findFirst.mockResolvedValue({
      id: 'hb-1',
      bookingReference: 'HTL-100',
      passengerId: 'owner-1',
      bookingStatus: 'CONFIRMED',
    });

    await expect(hospitalityBookingService.cancelBooking('HTL-100', 'other-user')).rejects.toThrow(
      'FORBIDDEN'
    );

    mockPrisma.hotelBooking.findFirst.mockResolvedValue({
      id: 'hb-1',
      bookingReference: 'HTL-100',
      passengerId: 'owner-1',
      bookingStatus: 'COMPLETED',
    });

    await expect(hospitalityBookingService.cancelBooking('HTL-100', 'owner-1')).rejects.toThrow(
      'CANNOT_CANCEL'
    );
  });

  it('atomically cancels hotel booking, releases inventory once, and handles idempotent retries', async () => {
    mockPrisma.hotelBooking.findFirst.mockResolvedValue({
      id: 'hb-2',
      bookingReference: 'HTL-200',
      passengerId: 'owner-1',
      bookingStatus: 'CONFIRMED',
    });
    mockPrisma.hotelBooking.updateMany.mockResolvedValue({ count: 1 });
    mockInventoryService.releaseReservation.mockResolvedValue([
      { hotelId: 'h-1', roomTypeId: 'r-1', dates: ['2026-12-10'] },
    ]);
    mockPrisma.hotelBooking.findUnique.mockResolvedValue({
      id: 'hb-2',
      bookingReference: 'HTL-200',
      passengerId: 'owner-1',
      bookingStatus: 'CANCELLED',
    });

    const cancelled = await hospitalityBookingService.cancelBooking('HTL-200', 'owner-1');
    expect(cancelled.bookingStatus).toBe('CANCELLED');
    expect(mockInventoryService.releaseReservation).toHaveBeenCalledTimes(1);
    expect(mockInventoryService.emitSyncEvents).toHaveBeenCalledTimes(1);

    // Idempotent retry when already CANCELLED does not re-release inventory
    mockPrisma.hotelBooking.findFirst.mockResolvedValue({
      id: 'hb-2',
      bookingReference: 'HTL-200',
      passengerId: 'owner-1',
      bookingStatus: 'CANCELLED',
    });
    const retryRes = await hospitalityBookingService.cancelBooking('HTL-200', 'owner-1');
    expect(retryRes.bookingStatus).toBe('CANCELLED');
    expect(mockInventoryService.releaseReservation).toHaveBeenCalledTimes(1);
  });

  it('enforces ownership and atomic cancellation for heritage tour bookings', async () => {
    mockPrisma.heritageTourBooking.findFirst.mockResolvedValue({
      id: 'tb-1',
      bookingReference: 'HER-100',
      passengerId: 'owner-1',
      bookingStatus: 'CONFIRMED',
    });

    await expect(
      heritageTourBookingService.cancelBooking('other-user', 'HER-100', 'Changed plans')
    ).rejects.toThrow('Access denied');

    mockPrisma.heritageTourBooking.updateMany.mockResolvedValue({ count: 1 });
    mockPrisma.heritageTourBooking.findUnique.mockResolvedValue({
      id: 'tb-1',
      bookingReference: 'HER-100',
      passengerId: 'owner-1',
      bookingStatus: 'CANCELLED',
      cancellationReason: 'Changed plans',
    });

    const res = await heritageTourBookingService.cancelBooking('owner-1', 'HER-100', 'Changed plans');
    expect(res?.bookingStatus).toBe('CANCELLED');

    mockPrisma.heritageTourBooking.findFirst.mockResolvedValue({
      id: 'tb-2',
      bookingReference: 'HER-200',
      passengerId: 'owner-1',
      bookingStatus: 'COMPLETED',
    });

    await expect(
      heritageTourBookingService.cancelBooking('owner-1', 'HER-200', 'Changed plans')
    ).rejects.toThrow('CANNOT_CANCEL');
  });
});
