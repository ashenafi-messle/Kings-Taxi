import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockPrisma } = vi.hoisted(() => {
  const count = vi.fn();
  const aggregate = vi.fn();
  const findMany = vi.fn();
  const model = () => ({ count, aggregate, findMany });
  return {
    mockPrisma: {
      passenger: model(),
      driver: model(),
      booking: model(),
      payment: model(),
      hotelPartner: model(),
      hotelRoomType: model(),
      heritageSite: model(),
      heritageTourBooking: model(),
      supportTicket: model(),
      hotelBooking: model(),
      hotelBookingRoom: model(),
    },
  };
});

vi.mock('../../src/core/database/prisma', () => ({ prisma: mockPrisma }));

import { adminDashboardService } from '../../src/modules/dashboard/adminDashboard.service';

describe('Super Admin Dashboard Overview', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.passenger.count.mockResolvedValue(0);
    mockPrisma.driver.count.mockResolvedValue(0);
    mockPrisma.booking.count.mockResolvedValue(0);
    mockPrisma.payment.count.mockResolvedValue(0);
    mockPrisma.hotelPartner.count.mockResolvedValue(0);
    mockPrisma.heritageSite.count.mockResolvedValue(0);
    mockPrisma.supportTicket.count.mockResolvedValue(0);
    mockPrisma.hotelBooking.count.mockResolvedValue(0);
    mockPrisma.heritageTourBooking.count.mockResolvedValue(0);
    mockPrisma.passenger.findMany.mockResolvedValue([]);
    mockPrisma.driver.findMany.mockResolvedValue([]);
    mockPrisma.booking.findMany.mockResolvedValue([]);
    mockPrisma.payment.findMany.mockResolvedValue([]);
    mockPrisma.supportTicket.findMany.mockResolvedValue([]);
    mockPrisma.hotelBooking.findMany.mockResolvedValue([]);
    mockPrisma.heritageTourBooking.findMany.mockResolvedValue([]);
    mockPrisma.hotelRoomType.aggregate.mockResolvedValue({ _sum: { totalInventory: 0 } });
    mockPrisma.hotelBookingRoom.aggregate.mockResolvedValue({ _sum: { quantity: 0 } });
    mockPrisma.payment.aggregate.mockResolvedValue({ _sum: { amount: 0 } });
  });

  it('returns a valid empty-platform overview without fabricated values', async () => {
    const now = new Date('2026-12-04T11:00:00Z');
    const from = new Date('2026-12-03T11:00:00Z');
    const result = await adminDashboardService.getOverview({
      from,
      to: now,
      preset: '30d',
      timezone: 'UTC',
    });

    expect(result.kpis.registeredPassengers).toBe(0);
    expect(result.kpis.activeLiveRides).toBe(0);
    expect(result.kpis.todayGrossRevenueETB).toBe(0);
    expect(result.trends.revenue.length).toBeGreaterThan(0);
    expect(result.metadata.activeRideDefinition).toContain('TRIP_STARTED');
  });

  it('uses TRIP_STARTED for active ride counts and a period range for requests', async () => {
    const now = new Date('2026-12-04T11:00:00Z');
    mockPrisma.booking.count.mockImplementation((args: any) => {
      if (args?.where?.bookingStatus === 'TRIP_STARTED') return Promise.resolve(3);
      if (args?.where?.createdAt) return Promise.resolve(7);
      return Promise.resolve(0);
    });

    const result = await adminDashboardService.getOverview({
      from: new Date('2026-12-03T11:00:00Z'),
      to: now,
      preset: '7d',
      timezone: 'UTC',
    });

    expect(mockPrisma.booking.count).toHaveBeenCalledWith({
      where: { bookingStatus: 'TRIP_STARTED' },
    });
    expect(result.kpis.activeLiveRides).toBe(3);
    expect(result.kpis.rideRequests).toBe(7);
  });
});
