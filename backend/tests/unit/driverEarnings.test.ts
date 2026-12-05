import { describe, it, expect, vi, beforeEach } from 'vitest';
import { DriverEarningStatus, DriverEarningTransactionType, PaymentMethod, PaymentStatus } from '@prisma/client';

const { mockPrisma } = vi.hoisted(() => {
  const mock: any = {
    driverEarningLedger: {
      upsert: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
      aggregate: vi.fn(),
      count: vi.fn(),
      findMany: vi.fn(),
      findFirst: vi.fn(),
    },
  };
  return { mockPrisma: mock };
});

vi.mock('../../src/core/database/prisma', () => ({
  prisma: mockPrisma,
}));

import {
  driverEarningsService,
  getAddisPeriodBoundaries,
  toMinorUnits,
  fromMinorUnits,
  DEFAULT_TAXI_COMMISSION_RATE,
} from '../../src/modules/earnings/driverEarnings.service';

describe('Driver Earnings Ledger & API Service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('computes Africa/Addis_Ababa (UTC+3) period boundaries accurately across UTC midnight', () => {
    // 2026-11-29 21:30:00 UTC is 2026-11-30 00:30:00 in Africa/Addis_Ababa
    const utcNight = new Date('2026-11-29T21:30:00.000Z');
    const bounds = getAddisPeriodBoundaries(utcNight);

    expect(bounds.timezone).toBe('Africa/Addis_Ababa');
    expect(bounds.todayDate).toBe('2026-11-30');
    expect(bounds.todayStart.toISOString()).toBe('2026-11-29T21:00:00.000Z');
    expect(bounds.todayEnd.toISOString()).toBe('2026-11-30T20:59:59.999Z');
    expect(bounds.monthStart.toISOString()).toBe('2026-10-31T21:00:00.000Z');
  });

  it('converts ETB to integer minor units (santim) without floating-point drift', () => {
    expect(toMinorUnits(185.5)).toBe(18550);
    expect(fromMinorUnits(18550)).toBe(185.5);
    expect(DEFAULT_TAXI_COMMISSION_RATE).toBe(0);
  });

  it('creates idempotent PENDING trip earning when payment is not yet settled, and CONFIRMED on SUCCESS', async () => {
    mockPrisma.driverEarningLedger.upsert.mockResolvedValue({ id: 'led-1', status: DriverEarningStatus.PENDING });

    await driverEarningsService.recordTripCompletionEarning({
      tx: mockPrisma,
      driverId: 'drv-1',
      bookingId: 'book-1',
      tripId: 'trip-1',
      tripReference: 'KT-101',
      fareAmountETB: 250,
      completedAt: new Date('2026-11-30T08:00:00.000Z'),
      payment: null,
    });

    expect(mockPrisma.driverEarningLedger.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { idempotencyKey: 'trip_earning:book-1' },
        update: {},
        create: expect.objectContaining({
          driverId: 'drv-1',
          bookingId: 'book-1',
          grossAmountMinor: 25000,
          commissionAmountMinor: 0,
          netAmountMinor: 25000,
          status: DriverEarningStatus.PENDING,
          transactionType: DriverEarningTransactionType.TRIP_EARNING,
        }),
      })
    );

    mockPrisma.driverEarningLedger.upsert.mockResolvedValue({ id: 'led-2', status: DriverEarningStatus.CONFIRMED });
    await driverEarningsService.recordTripCompletionEarning({
      tx: mockPrisma,
      driverId: 'drv-1',
      bookingId: 'book-2',
      tripId: 'trip-2',
      tripReference: 'KT-102',
      fareAmountETB: 320,
      completedAt: new Date('2026-11-30T08:30:00.000Z'),
      payment: { id: 'pay-2', paymentMethod: PaymentMethod.TELEBIRR, paymentStatus: PaymentStatus.SUCCESS },
    });

    expect(mockPrisma.driverEarningLedger.upsert).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: { idempotencyKey: 'trip_earning:book-2' },
        create: expect.objectContaining({
          status: DriverEarningStatus.CONFIRMED,
          paymentMethod: PaymentMethod.TELEBIRR,
          netAmountMinor: 32000,
        }),
      })
    );
  });

  it('skips crediting failed or refunded payments and rejects zero/negative fares', async () => {
    const skipped = await driverEarningsService.recordTripCompletionEarning({
      tx: mockPrisma,
      driverId: 'drv-1',
      bookingId: 'book-fail',
      fareAmountETB: 150,
      completedAt: new Date(),
      payment: { id: 'pay-fail', paymentMethod: PaymentMethod.CHAPA, paymentStatus: PaymentStatus.FAILED },
    });
    expect(skipped).toBeNull();
    expect(mockPrisma.driverEarningLedger.upsert).not.toHaveBeenCalled();

    await expect(
      driverEarningsService.recordTripCompletionEarning({
        tx: mockPrisma,
        driverId: 'drv-1',
        bookingId: 'book-zero',
        fareAmountETB: 0,
        completedAt: new Date(),
      })
    ).rejects.toMatchObject({ code: 'INVALID_MONETARY_AMOUNT', statusCode: 400 });
  });

  it('promotes pending earning on payment SUCCESS and creates REFUND_REVERSAL on REFUNDED', async () => {
    mockPrisma.driverEarningLedger.findUnique.mockResolvedValueOnce({
      id: 'led-1',
      driverId: 'drv-1',
      bookingId: 'book-1',
      tripId: 'trip-1',
      status: DriverEarningStatus.PENDING,
      currency: 'ETB',
      grossAmountMinor: 25000,
      netAmountMinor: 25000,
      tripReference: 'KT-101',
    });
    mockPrisma.driverEarningLedger.update.mockResolvedValueOnce({ id: 'led-1', status: DriverEarningStatus.CONFIRMED });

    const confirmed = await driverEarningsService.syncPaymentSettlement(mockPrisma, {
      bookingId: 'book-1',
      paymentId: 'pay-1',
      paymentMethod: PaymentMethod.CBE_BIRR,
      paymentStatus: PaymentStatus.SUCCESS,
    });
    expect(confirmed?.status).toBe(DriverEarningStatus.CONFIRMED);

    mockPrisma.driverEarningLedger.findUnique.mockResolvedValueOnce({
      id: 'led-1',
      driverId: 'drv-1',
      bookingId: 'book-1',
      tripId: 'trip-1',
      status: DriverEarningStatus.CONFIRMED,
      currency: 'ETB',
      grossAmountMinor: 25000,
      netAmountMinor: 25000,
      tripReference: 'KT-101',
    });
    mockPrisma.driverEarningLedger.upsert.mockResolvedValueOnce({
      id: 'led-rev-1',
      transactionType: DriverEarningTransactionType.REFUND_REVERSAL,
      netAmountMinor: -25000,
    });

    const reversed = await driverEarningsService.syncPaymentSettlement(mockPrisma, {
      bookingId: 'book-1',
      paymentId: 'pay-1',
      paymentMethod: PaymentMethod.CBE_BIRR,
      paymentStatus: PaymentStatus.REFUNDED,
    });
    expect(reversed?.transactionType).toBe(DriverEarningTransactionType.REFUND_REVERSAL);
    expect(mockPrisma.driverEarningLedger.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { idempotencyKey: 'refund_reversal:pay-1' },
        create: expect.objectContaining({
          netAmountMinor: -25000,
          transactionType: DriverEarningTransactionType.REFUND_REVERSAL,
        }),
      })
    );
  });

  it('aggregates overview balances and trip counts strictly for the authenticated driver', async () => {
    mockPrisma.driverEarningLedger.aggregate
      .mockResolvedValueOnce({ _sum: { netAmountMinor: 125000, grossAmountMinor: 125000, commissionAmountMinor: 0 } })
      .mockResolvedValueOnce({ _sum: { netAmountMinor: 18000 } })
      .mockResolvedValueOnce({ _sum: { netAmountMinor: 35000 } })
      .mockResolvedValueOnce({ _sum: { netAmountMinor: 75000 } })
      .mockResolvedValueOnce({ _sum: { netAmountMinor: 125000 } });

    mockPrisma.driverEarningLedger.count
      .mockResolvedValueOnce(8)
      .mockResolvedValueOnce(2)
      .mockResolvedValueOnce(4)
      .mockResolvedValueOnce(8)
      .mockResolvedValueOnce(1);

    const overview = await driverEarningsService.getOverview('drv-1', new Date('2026-11-30T09:00:00.000Z'));
    expect(overview.currency).toBe('ETB');
    expect(overview.timezone).toBe('Africa/Addis_Ababa');
    expect(overview.totalEarnings).toBe(1250);
    expect(overview.availableBalance).toBe(1250);
    expect(overview.pendingEarnings).toBe(180);
    expect(overview.todayEarnings).toBe(350);
    expect(overview.weekEarnings).toBe(750);
    expect(overview.monthEarnings).toBe(1250);
    expect(overview.completedTrips).toBe(8);
    expect(overview.todayTrips).toBe(2);
    expect(overview.pendingTrips).toBe(1);
  });

  it('enforces ownership and UUID validation on getTransactionDetail and rejects invalid filters on getHistory', async () => {
    await expect(driverEarningsService.getTransactionDetail('drv-1', 'not-a-uuid')).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      statusCode: 400,
    });

    mockPrisma.driverEarningLedger.findFirst.mockResolvedValueOnce(null);
    await expect(
      driverEarningsService.getTransactionDetail('drv-1', '11111111-1111-4111-8111-111111111111')
    ).rejects.toMatchObject({
      code: 'TRANSACTION_NOT_FOUND',
      statusCode: 404,
    });

    await expect(
      driverEarningsService.getHistory('drv-1', {
        period: 'custom',
        startDate: '2026-11-30',
        endDate: '2026-11-01',
      })
    ).rejects.toMatchObject({
      code: 'INVALID_DATE_RANGE',
      statusCode: 400,
    });

    await expect(
      driverEarningsService.getHistory('drv-1', {
        page: Number('abc'),
        limit: 15,
        period: 'all',
      })
    ).rejects.toMatchObject({
      code: 'INVALID_PAGINATION',
      statusCode: 400,
    });

    await expect(
      driverEarningsService.getHistory('drv-1', {
        page: 1,
        limit: 15,
        period: 'invalid' as any,
      })
    ).rejects.toMatchObject({
      code: 'INVALID_FILTER',
      statusCode: 400,
    });
  });

  it('returns zeroed overview and empty history for a driver with no ledger records', async () => {
    mockPrisma.driverEarningLedger.aggregate.mockResolvedValue({
      _sum: { netAmountMinor: null, grossAmountMinor: null, commissionAmountMinor: null },
    });
    mockPrisma.driverEarningLedger.count.mockResolvedValue(0);
    mockPrisma.driverEarningLedger.findMany.mockResolvedValue([]);

    const overview = await driverEarningsService.getOverview('drv-empty');
    expect(overview.totalEarnings).toBe(0);
    expect(overview.availableBalance).toBe(0);
    expect(overview.pendingEarnings).toBe(0);
    expect(overview.completedTrips).toBe(0);

    const history = await driverEarningsService.getHistory('drv-empty', {
      page: 1,
      limit: 15,
      period: 'all',
    });
    expect(history.items).toEqual([]);
    expect(history.periodTotal).toBe(0);
    expect(history.pagination).toEqual({
      page: 1,
      limit: 15,
      total: 0,
      totalPages: 1,
    });
  });
});
