import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BookingStatus,
  DriverAvailabilityStatus,
  HeritageTourBookingStatus,
  HotelBookingStatus,
  PaymentStatus,
  PaymentType,
} from '@prisma/client';

const { mockPrisma } = vi.hoisted(() => ({
  mockPrisma: {
    $queryRaw: vi.fn(),
    passenger: { count: vi.fn() },
    driver: {
      count: vi.fn(),
      groupBy: vi.fn(),
      findMany: vi.fn(),
    },
    booking: {
      count: vi.fn(),
      findMany: vi.fn(),
      groupBy: vi.fn(),
    },
    hotel: { count: vi.fn() },
    hotelRoomType: { aggregate: vi.fn() },
    hotelBooking: { groupBy: vi.fn(), findMany: vi.fn() },
    heritageSite: { count: vi.fn() },
    heritageTourBooking: { groupBy: vi.fn(), findMany: vi.fn() },
    supportTicket: { count: vi.fn() },
    payment: { groupBy: vi.fn() },
  },
}));

vi.mock('../../src/core/database/prisma', () => ({
  prisma: mockPrisma,
}));

import {
  adminDashboardService,
  clearDashboardOverviewCache,
  resolveDashboardDateRange,
} from '../../src/modules/dashboard/adminDashboard.service';

describe('Super Admin Dashboard Backend', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearDashboardOverviewCache();
  });

  it('validates date ranges and rejects invalid or reversed custom ranges', () => {
    const sevenDay = resolveDashboardDateRange('7d', undefined, undefined, new Date('2026-12-04T10:00:00Z'));
    expect(sevenDay.dayKeys).toHaveLength(7);

    const custom = resolveDashboardDateRange('custom', '2026-12-01', '2026-12-03');
    expect(custom.dayKeys).toEqual(['2026-12-01', '2026-12-02', '2026-12-03']);

    expect(() => resolveDashboardDateRange('custom', '2026-12-05', '2026-12-01')).toThrow();
    expect(() => resolveDashboardDateRange('custom', 'not-a-date', '2026-12-01')).toThrow();
    expect(() => resolveDashboardDateRange('custom', '2024-01-01', '2026-12-01')).toThrow();
  });

  it('aggregates real passenger, driver availability, ride, hotel, heritage, financial, and continuous chart metrics', async () => {
    mockPrisma.passenger.count
      .mockResolvedValueOnce(120) // totalPassengers
      .mockResolvedValueOnce(110) // activePassengers
      .mockResolvedValueOnce(8); // newPassengersInPeriod

    mockPrisma.driver.count
      .mockResolvedValueOnce(40) // totalDrivers
      .mockResolvedValueOnce(35); // approvedDrivers

    mockPrisma.driver.groupBy.mockResolvedValue([
      { availabilityStatus: DriverAvailabilityStatus.AVAILABLE, _count: { _all: 10 } },
      { availabilityStatus: DriverAvailabilityStatus.ONLINE, _count: { _all: 4 } },
      { availabilityStatus: DriverAvailabilityStatus.ON_TRIP, _count: { _all: 3 } },
      { availabilityStatus: DriverAvailabilityStatus.OFFLINE, _count: { _all: 23 } },
    ]);

    // 2 drivers assigned to active bookings -> availableDrivers = (10 + 4) - 2 = 12
    mockPrisma.booking.findMany
      .mockResolvedValueOnce([{ driverId: 'drv-1' }, { driverId: 'drv-2' }]) // driversAssignedToActiveRides
      .mockResolvedValueOnce([]); // recentCompletedRides

    mockPrisma.booking.count.mockResolvedValueOnce(3); // activeLiveRides (TRIP_STARTED)

    mockPrisma.booking.groupBy.mockResolvedValue([
      { bookingStatus: BookingStatus.TRIP_COMPLETED, _count: { _all: 45 } },
      { bookingStatus: BookingStatus.CANCELLED, _count: { _all: 5 } },
      { bookingStatus: BookingStatus.REJECTED, _count: { _all: 2 } },
      { bookingStatus: BookingStatus.EXPIRED, _count: { _all: 3 } },
      { bookingStatus: BookingStatus.TRIP_STARTED, _count: { _all: 3 } },
    ]);

    mockPrisma.hotel.count.mockResolvedValue(6);
    mockPrisma.hotelRoomType.aggregate.mockResolvedValue({ _sum: { totalInventory: 120 } });
    mockPrisma.hotelBooking.groupBy.mockResolvedValue([
      { bookingStatus: HotelBookingStatus.PENDING, _count: { _all: 4 } },
      { bookingStatus: HotelBookingStatus.CONFIRMED, _count: { _all: 9 } },
      { bookingStatus: HotelBookingStatus.CANCELLED, _count: { _all: 2 } },
      { bookingStatus: HotelBookingStatus.COMPLETED, _count: { _all: 11 } },
    ]);

    mockPrisma.heritageSite.count.mockResolvedValue(14);
    mockPrisma.heritageTourBooking.groupBy.mockResolvedValue([
      { bookingStatus: HeritageTourBookingStatus.REQUESTED, _count: { _all: 3 } },
      { bookingStatus: HeritageTourBookingStatus.CONFIRMED, _count: { _all: 7 } },
      { bookingStatus: HeritageTourBookingStatus.CANCELLED, _count: { _all: 1 } },
      { bookingStatus: HeritageTourBookingStatus.COMPLETED, _count: { _all: 5 } },
    ]);

    mockPrisma.supportTicket.count.mockResolvedValue(4);

    mockPrisma.payment.groupBy
      .mockResolvedValueOnce([
        { paymentStatus: PaymentStatus.SUCCESS, _count: { _all: 50 }, _sum: { amount: 25000 } },
        { paymentStatus: PaymentStatus.PENDING, _count: { _all: 4 }, _sum: { amount: 1800 } },
        { paymentStatus: PaymentStatus.FAILED, _count: { _all: 3 }, _sum: { amount: 900 } },
        { paymentStatus: PaymentStatus.REFUNDED, _count: { _all: 1 }, _sum: { amount: 500 } },
      ])
      .mockResolvedValueOnce([
        { paymentType: PaymentType.TAXI_RIDE, _sum: { amount: 15000 } },
        { paymentType: PaymentType.HOTEL_RESERVATION, _sum: { amount: 7000 } },
        { paymentType: PaymentType.HERITAGE_TOUR, _sum: { amount: 3000 } },
      ]);

    mockPrisma.driver.findMany.mockResolvedValue([]);
    mockPrisma.hotelBooking.findMany.mockResolvedValue([]);
    mockPrisma.heritageTourBooking.findMany.mockResolvedValue([]);

    // SQL queries: SELECT 1, dailyRevenue, dailyRides, dailyPaxReg, dailyDrvReg, hourlyRides
    mockPrisma.$queryRaw
      .mockResolvedValueOnce([{ '?column?': 1 }])
      .mockResolvedValueOnce([
        { day_key: '2026-12-01', payment_type: 'TAXI_RIDE', total_amount: 5000 },
        { day_key: '2026-12-03', payment_type: 'HOTEL_RESERVATION', total_amount: 7000 },
      ])
      .mockResolvedValueOnce([
        { day_key: '2026-12-01', booking_status: 'TRIP_COMPLETED', cnt: 10 },
        { day_key: '2026-12-01', booking_status: 'CANCELLED', cnt: 2 },
      ])
      .mockResolvedValueOnce([{ day_key: '2026-12-02', cnt: 4 }])
      .mockResolvedValueOnce([{ day_key: '2026-12-03', cnt: 2 }])
      .mockResolvedValueOnce([{ hour_num: 9, cnt: 12 }]);

    const overview = await adminDashboardService.getOverview({
      preset: 'custom',
      from: '2026-12-01',
      to: '2026-12-03',
    });

    expect(overview.kpis.registeredPassengers).toBe(120);
    expect(overview.kpis.activePassengers).toBe(110);
    expect(overview.kpis.newPassengersInPeriod).toBe(8);

    expect(overview.kpis.totalDrivers).toBe(40);
    expect(overview.kpis.approvedDrivers).toBe(35);
    expect(overview.kpis.onlineDrivers).toBe(17);
    expect(overview.kpis.availableDrivers).toBe(12);
    expect(overview.kpis.driversOnActiveRides).toBe(2);

    expect(overview.kpis.activeLiveRides).toBe(3);
    expect(overview.kpis.todayCompletedRides).toBe(45);
    expect(overview.kpis.cancelledRides).toBe(5);
    expect(overview.kpis.completionRate).toBe(90);

    // Financial excludes PENDING, FAILED, REFUNDED from grossSuccessfulRevenueETB
    expect(overview.kpis.todayGrossRevenueETB).toBe(25000);
    expect(overview.summary.financial.pendingAmountETB).toBe(1800);
    expect(overview.summary.financial.failedPaymentCount).toBe(3);
    expect(overview.summary.financial.refundedAmountETB).toBe(500);
    expect(overview.summary.financial.ridesRevenueETB).toBe(15000);
    expect(overview.summary.financial.hotelRevenueETB).toBe(7000);
    expect(overview.summary.financial.heritageRevenueETB).toBe(3000);

    // Hotel & Heritage bookings
    expect(overview.summary.hotelBookings).toEqual({
      total: 26,
      pending: 4,
      confirmed: 9,
      cancelled: 2,
      completed: 11,
    });
    expect(overview.summary.heritageBookings).toEqual({
      total: 16,
      pending: 3,
      confirmed: 7,
      cancelled: 1,
      completed: 5,
    });

    // Continuous 3-day buckets including zero-activity day 2026-12-02
    expect(overview.trends.revenue).toHaveLength(3);
    expect(overview.trends.revenue[1]).toEqual(
      expect.objectContaining({ date: '2026-12-02', totalRevenue: 0, completedRides: 0 })
    );
    expect(overview.trends.passengerRegistrations[1]).toEqual({ date: '2026-12-02', count: 4 });
    expect(overview.trends.driverRegistrations[2]).toEqual({ date: '2026-12-03', count: 2 });
    expect(overview.trends.hourlyVolume).toHaveLength(24);
    expect(overview.trends.hourlyVolume[9]).toEqual({ hour: '09:00', rides: 12 });
  });

  it('handles an empty database cleanly with zero values', async () => {
    mockPrisma.passenger.count.mockResolvedValue(0);
    mockPrisma.driver.count.mockResolvedValue(0);
    mockPrisma.driver.groupBy.mockResolvedValue([]);
    mockPrisma.booking.findMany.mockResolvedValue([]);
    mockPrisma.booking.count.mockResolvedValue(0);
    mockPrisma.booking.groupBy.mockResolvedValue([]);
    mockPrisma.hotel.count.mockResolvedValue(0);
    mockPrisma.hotelRoomType.aggregate.mockResolvedValue({ _sum: { totalInventory: null } });
    mockPrisma.hotelBooking.groupBy.mockResolvedValue([]);
    mockPrisma.heritageSite.count.mockResolvedValue(0);
    mockPrisma.heritageTourBooking.groupBy.mockResolvedValue([]);
    mockPrisma.supportTicket.count.mockResolvedValue(0);
    mockPrisma.payment.groupBy.mockResolvedValue([]);
    mockPrisma.driver.findMany.mockResolvedValue([]);
    mockPrisma.hotelBooking.findMany.mockResolvedValue([]);
    mockPrisma.heritageTourBooking.findMany.mockResolvedValue([]);
    mockPrisma.$queryRaw.mockResolvedValue([]);

    const overview = await adminDashboardService.getOverview({ preset: 'today' });

    expect(overview.kpis.registeredPassengers).toBe(0);
    expect(overview.kpis.totalDrivers).toBe(0);
    expect(overview.kpis.activeLiveRides).toBe(0);
    expect(overview.kpis.todayGrossRevenueETB).toBe(0);
    expect(overview.trends.revenue).toHaveLength(1);
    expect(overview.recentActivity).toEqual([]);
  });
});
