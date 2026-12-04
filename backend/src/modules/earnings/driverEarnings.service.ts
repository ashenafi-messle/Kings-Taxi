import { DriverEarningStatus, DriverEarningTransactionType, PaymentMethod, PaymentStatus, Prisma } from '@prisma/client';
import { prisma } from '../../core/database/prisma';
import { AppError } from '../../core/errors/appError';
import { ADDIS_TIMEZONE, getAddisCurrentDateString } from '../hospitality/utils/addisDate';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Kings Taxi Gondar taxi tariff currently configures zero platform commission
 * on driver trip fares. Commission is explicitly modeled as 0 minor units unless
 * a platform commission policy is configured in the future.
 */
export const DEFAULT_TAXI_COMMISSION_RATE = 0;
export const DEFAULT_CURRENCY = 'ETB';

export function toMinorUnits(amountETB: number): number {
  if (!Number.isFinite(amountETB)) {
    throw new AppError('Invalid monetary amount.', 400, 'INVALID_MONETARY_AMOUNT');
  }
  return Math.round(amountETB * 100);
}

export function fromMinorUnits(amountMinor: number): number {
  return Number((amountMinor / 100).toFixed(2));
}

/**
 * Converts a YYYY-MM-DD calendar date in Africa/Addis_Ababa (UTC+3, no DST)
 * to its exact UTC start/end timestamps.
 */
function addisDateToUtcBounds(dateStr: string): { start: Date; end: Date } {
  if (!DATE_REGEX.test(dateStr)) {
    throw new AppError('Date must be formatted as YYYY-MM-DD.', 400, 'INVALID_DATE_FORMAT');
  }
  const start = new Date(`${dateStr}T00:00:00.000+03:00`);
  const end = new Date(`${dateStr}T23:59:59.999+03:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    throw new AppError('Invalid calendar date provided.', 400, 'INVALID_CALENDAR_DATE');
  }
  return { start, end };
}

export function getAddisPeriodBoundaries(now: Date = new Date()): {
  timezone: string;
  todayDate: string;
  todayStart: Date;
  todayEnd: Date;
  weekStart: Date;
  weekEnd: Date;
  monthStart: Date;
  monthEnd: Date;
} {
  const todayStr = getAddisCurrentDateString(now);
  const { start: todayStart, end: todayEnd } = addisDateToUtcBounds(todayStr);

  // Day-of-week in Addis Ababa (0=Sun..6=Sat -> Monday-first week)
  const addisMidday = new Date(`${todayStr}T12:00:00.000+03:00`);
  const dow = addisMidday.getUTCDay(); // safe because +03:00 12:00 is 09:00 UTC same day
  const daysSinceMonday = dow === 0 ? 6 : dow - 1;

  const weekStartDate = new Date(addisMidday);
  weekStartDate.setUTCDate(weekStartDate.getUTCDate() - daysSinceMonday);
  const weekStartStr = weekStartDate.toISOString().slice(0, 10);

  const weekEndDate = new Date(weekStartDate);
  weekEndDate.setUTCDate(weekEndDate.getUTCDate() + 6);
  const weekEndStr = weekEndDate.toISOString().slice(0, 10);

  const [yearStr, monthStr] = todayStr.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const lastDayOfMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const monthStartStr = `${yearStr}-${monthStr}-01`;
  const monthEndStr = `${yearStr}-${monthStr}-${String(lastDayOfMonth).padStart(2, '0')}`;

  return {
    timezone: ADDIS_TIMEZONE,
    todayDate: todayStr,
    todayStart,
    todayEnd,
    weekStart: addisDateToUtcBounds(weekStartStr).start,
    weekEnd: addisDateToUtcBounds(weekEndStr).end,
    monthStart: addisDateToUtcBounds(monthStartStr).start,
    monthEnd: addisDateToUtcBounds(monthEndStr).end,
  };
}

export interface RecordTripEarningInput {
  tx: Prisma.TransactionClient;
  driverId: string;
  bookingId: string;
  tripId?: string | null;
  tripReference?: string | null;
  currency?: string;
  fareAmountETB: number;
  completedAt: Date;
  payment?: {
    id: string;
    paymentMethod: PaymentMethod;
    paymentStatus: PaymentStatus;
  } | null;
}

export class DriverEarningsService {
  /**
   * Authoritative, idempotent ledger credit called inside trip completion transaction.
   * Prevents duplicate credits via unique `idempotencyKey = trip_earning:<bookingId>`.
   */
  async recordTripCompletionEarning(input: RecordTripEarningInput) {
    const {
      tx,
      driverId,
      bookingId,
      tripId,
      tripReference,
      currency = DEFAULT_CURRENCY,
      fareAmountETB,
      completedAt,
      payment,
    } = input;

    if (!driverId || !bookingId) {
      throw new AppError('driverId and bookingId are required for ledger credit.', 400, 'VALIDATION_ERROR');
    }

    const grossAmountMinor = toMinorUnits(fareAmountETB);
    if (grossAmountMinor <= 0) {
      throw new AppError('Trip fare must be greater than zero to record an earning.', 400, 'INVALID_MONETARY_AMOUNT');
    }

    if (payment?.paymentStatus === PaymentStatus.FAILED || payment?.paymentStatus === PaymentStatus.REFUNDED) {
      return null;
    }

    const commissionAmountMinor = Math.round(grossAmountMinor * DEFAULT_TAXI_COMMISSION_RATE);
    const netAmountMinor = grossAmountMinor - commissionAmountMinor;
    const idempotencyKey = `trip_earning:${bookingId}`;

    const status =
      payment?.paymentStatus === PaymentStatus.SUCCESS
        ? DriverEarningStatus.CONFIRMED
        : DriverEarningStatus.PENDING;

    return tx.driverEarningLedger.upsert({
      where: { idempotencyKey },
      update: {},
      create: {
        driverId,
        bookingId,
        tripId: tripId || null,
        paymentId: payment?.id || null,
        transactionType: DriverEarningTransactionType.TRIP_EARNING,
        status,
        currency,
        grossAmountMinor,
        commissionAmountMinor,
        netAmountMinor,
        idempotencyKey,
        tripReference: tripReference || null,
        paymentMethod: payment?.paymentMethod || 'CASH_OR_PENDING',
        description: `Trip earning${tripReference ? ` (${tripReference})` : ''}`,
        metadata: {
          commissionRate: DEFAULT_TAXI_COMMISSION_RATE,
          recognitionPolicy:
            status === DriverEarningStatus.CONFIRMED
              ? 'CONFIRMED_ON_PAYMENT_SUCCESS'
              : 'PENDING_PAYMENT_CONFIRMATION',
        },
        effectiveAt: completedAt,
      },
    });
  }

  /**
   * Promotes a pending trip earning to CONFIRMED when payment settles (e.g., webhook SUCCESS),
   * or creates a REFUND_REVERSAL entry if a confirmed payment is refunded/reversed.
   */
  async syncPaymentSettlement(
    tx: Prisma.TransactionClient,
    params: {
      bookingId: string;
      paymentId: string;
      paymentMethod: PaymentMethod;
      paymentStatus: PaymentStatus;
    }
  ) {
    const existing = await tx.driverEarningLedger.findUnique({
      where: { idempotencyKey: `trip_earning:${params.bookingId}` },
    });

    if (!existing) {
      return null;
    }

    if (params.paymentStatus === PaymentStatus.SUCCESS) {
      if (existing.status === DriverEarningStatus.CONFIRMED) {
        return existing;
      }
      return tx.driverEarningLedger.update({
        where: { id: existing.id },
        data: {
          status: DriverEarningStatus.CONFIRMED,
          paymentId: params.paymentId,
          paymentMethod: params.paymentMethod,
        },
      });
    }

    if (params.paymentStatus === PaymentStatus.REFUNDED || params.paymentStatus === PaymentStatus.FAILED) {
      if (existing.status === DriverEarningStatus.PENDING) {
        return tx.driverEarningLedger.update({
          where: { id: existing.id },
          data: {
            status: DriverEarningStatus.REVERSED,
            paymentId: params.paymentId,
          },
        });
      }

      if (existing.status === DriverEarningStatus.CONFIRMED) {
        const reversalKey = `refund_reversal:${params.paymentId}`;
        return tx.driverEarningLedger.upsert({
          where: { idempotencyKey: reversalKey },
          update: {},
          create: {
            driverId: existing.driverId,
            bookingId: existing.bookingId,
            tripId: existing.tripId,
            paymentId: params.paymentId,
            transactionType: DriverEarningTransactionType.REFUND_REVERSAL,
            status: DriverEarningStatus.CONFIRMED,
            currency: existing.currency,
            grossAmountMinor: -Math.abs(existing.grossAmountMinor),
            commissionAmountMinor: 0,
            netAmountMinor: -Math.abs(existing.netAmountMinor),
            idempotencyKey: reversalKey,
            tripReference: existing.tripReference,
            paymentMethod: params.paymentMethod,
            description: `Reversal for refunded trip${existing.tripReference ? ` (${existing.tripReference})` : ''}`,
            effectiveAt: new Date(),
          },
        });
      }
    }

    return existing;
  }

  /**
   * Authoritative earnings summary for the authenticated driver.
   * totalEarnings = lifetime net CONFIRMED earnings in ETB.
   * availableBalance = lifetime net CONFIRMED earnings (no payout module exists yet).
   * pendingEarnings = net PENDING earnings awaiting payment settlement confirmation.
   */
  async getOverview(driverId: string, now: Date = new Date()) {
    const bounds = getAddisPeriodBoundaries(now);

    const [
      confirmedAgg,
      pendingAgg,
      todayAgg,
      weekAgg,
      monthAgg,
      completedTrips,
      todayTrips,
      weekTrips,
      monthTrips,
      pendingTrips,
    ] = await Promise.all([
      prisma.driverEarningLedger.aggregate({
        where: { driverId, status: DriverEarningStatus.CONFIRMED },
        _sum: { netAmountMinor: true, grossAmountMinor: true, commissionAmountMinor: true },
      }),
      prisma.driverEarningLedger.aggregate({
        where: { driverId, status: DriverEarningStatus.PENDING },
        _sum: { netAmountMinor: true },
      }),
      prisma.driverEarningLedger.aggregate({
        where: {
          driverId,
          status: DriverEarningStatus.CONFIRMED,
          effectiveAt: { gte: bounds.todayStart, lte: bounds.todayEnd },
        },
        _sum: { netAmountMinor: true },
      }),
      prisma.driverEarningLedger.aggregate({
        where: {
          driverId,
          status: DriverEarningStatus.CONFIRMED,
          effectiveAt: { gte: bounds.weekStart, lte: bounds.weekEnd },
        },
        _sum: { netAmountMinor: true },
      }),
      prisma.driverEarningLedger.aggregate({
        where: {
          driverId,
          status: DriverEarningStatus.CONFIRMED,
          effectiveAt: { gte: bounds.monthStart, lte: bounds.monthEnd },
        },
        _sum: { netAmountMinor: true },
      }),
      prisma.driverEarningLedger.count({
        where: {
          driverId,
          status: DriverEarningStatus.CONFIRMED,
          transactionType: DriverEarningTransactionType.TRIP_EARNING,
        },
      }),
      prisma.driverEarningLedger.count({
        where: {
          driverId,
          status: DriverEarningStatus.CONFIRMED,
          transactionType: DriverEarningTransactionType.TRIP_EARNING,
          effectiveAt: { gte: bounds.todayStart, lte: bounds.todayEnd },
        },
      }),
      prisma.driverEarningLedger.count({
        where: {
          driverId,
          status: DriverEarningStatus.CONFIRMED,
          transactionType: DriverEarningTransactionType.TRIP_EARNING,
          effectiveAt: { gte: bounds.weekStart, lte: bounds.weekEnd },
        },
      }),
      prisma.driverEarningLedger.count({
        where: {
          driverId,
          status: DriverEarningStatus.CONFIRMED,
          transactionType: DriverEarningTransactionType.TRIP_EARNING,
          effectiveAt: { gte: bounds.monthStart, lte: bounds.monthEnd },
        },
      }),
      prisma.driverEarningLedger.count({
        where: {
          driverId,
          status: DriverEarningStatus.PENDING,
          transactionType: DriverEarningTransactionType.TRIP_EARNING,
        },
      }),
    ]);

    const totalNetMinor = confirmedAgg._sum.netAmountMinor ?? 0;
    const totalGrossMinor = confirmedAgg._sum.grossAmountMinor ?? 0;
    const totalCommissionMinor = confirmedAgg._sum.commissionAmountMinor ?? 0;
    const pendingMinor = pendingAgg._sum.netAmountMinor ?? 0;
    const todayMinor = todayAgg._sum.netAmountMinor ?? 0;
    const weekMinor = weekAgg._sum.netAmountMinor ?? 0;
    const monthMinor = monthAgg._sum.netAmountMinor ?? 0;

    return {
      currency: DEFAULT_CURRENCY,
      timezone: bounds.timezone,
      commissionRate: DEFAULT_TAXI_COMMISSION_RATE,
      earningsDefinition: 'NET_CONFIRMED_EARNINGS',
      totalEarnings: fromMinorUnits(totalNetMinor),
      grossEarnings: fromMinorUnits(totalGrossMinor),
      totalCommission: fromMinorUnits(totalCommissionMinor),
      availableBalance: fromMinorUnits(totalNetMinor),
      pendingEarnings: fromMinorUnits(pendingMinor),
      todayEarnings: fromMinorUnits(todayMinor),
      weekEarnings: fromMinorUnits(weekMinor),
      monthEarnings: fromMinorUnits(monthMinor),
      completedTrips,
      todayTrips,
      weekTrips,
      monthTrips,
      pendingTrips,
      periodBoundaries: {
        todayStart: bounds.todayStart.toISOString(),
        todayEnd: bounds.todayEnd.toISOString(),
        weekStart: bounds.weekStart.toISOString(),
        weekEnd: bounds.weekEnd.toISOString(),
        monthStart: bounds.monthStart.toISOString(),
        monthEnd: bounds.monthEnd.toISOString(),
      },
      updatedAt: now.toISOString(),
    };
  }

  /**
   * Paginated, driver-scoped ledger history with server-side period/type/status filtering.
   */
  async getHistory(
    driverId: string,
    query: {
      page?: number;
      limit?: number;
      period?: 'today' | 'week' | 'month' | 'custom' | 'all';
      startDate?: string;
      endDate?: string;
      transactionType?: DriverEarningTransactionType;
      status?: DriverEarningStatus;
    }
  ) {
    if (query.page !== undefined && (!Number.isInteger(query.page) || query.page < 1)) {
      throw new AppError('page must be a positive integer.', 400, 'INVALID_PAGINATION');
    }
    if (query.limit !== undefined && (!Number.isInteger(query.limit) || query.limit < 1 || query.limit > 100)) {
      throw new AppError('limit must be an integer between 1 and 100.', 400, 'INVALID_PAGINATION');
    }

    const page = query.page ?? 1;
    const limit = Math.min(50, query.limit ?? 20);
    const skip = (page - 1) * limit;

    const where: Prisma.DriverEarningLedgerWhereInput = { driverId };

    if (query.transactionType) {
      if (!Object.values(DriverEarningTransactionType).includes(query.transactionType)) {
        throw new AppError('Invalid transactionType filter.', 400, 'INVALID_FILTER');
      }
      where.transactionType = query.transactionType;
    }

    if (query.status) {
      if (!Object.values(DriverEarningStatus).includes(query.status)) {
        throw new AppError('Invalid status filter.', 400, 'INVALID_FILTER');
      }
      where.status = query.status;
    }

    const period = query.period || 'all';
    if (!['today', 'week', 'month', 'custom', 'all'].includes(period)) {
      throw new AppError('Invalid period filter. Expected today, week, month, custom, or all.', 400, 'INVALID_FILTER');
    }
    const bounds = getAddisPeriodBoundaries();

    if (period === 'today') {
      where.effectiveAt = { gte: bounds.todayStart, lte: bounds.todayEnd };
    } else if (period === 'week') {
      where.effectiveAt = { gte: bounds.weekStart, lte: bounds.weekEnd };
    } else if (period === 'month') {
      where.effectiveAt = { gte: bounds.monthStart, lte: bounds.monthEnd };
    } else if (period === 'custom' || query.startDate || query.endDate) {
      const range: Prisma.DateTimeFilter = {};
      if (query.startDate) {
        range.gte = addisDateToUtcBounds(query.startDate).start;
      }
      if (query.endDate) {
        range.lte = addisDateToUtcBounds(query.endDate).end;
      }
      if (range.gte && range.lte && range.gte > range.lte) {
        throw new AppError('startDate must not be after endDate.', 400, 'INVALID_DATE_RANGE');
      }
      if (Object.keys(range).length > 0) {
        where.effectiveAt = range;
      }
    }

    const [items, total, filteredAgg] = await Promise.all([
      prisma.driverEarningLedger.findMany({
        where,
        orderBy: [{ effectiveAt: 'desc' }, { createdAt: 'desc' }],
        skip,
        take: limit,
        select: {
          id: true,
          transactionType: true,
          status: true,
          currency: true,
          grossAmountMinor: true,
          commissionAmountMinor: true,
          netAmountMinor: true,
          tripReference: true,
          paymentMethod: true,
          description: true,
          effectiveAt: true,
          createdAt: true,
          bookingId: true,
          tripId: true,
        },
      }),
      prisma.driverEarningLedger.count({ where }),
      prisma.driverEarningLedger.aggregate({
        where: { ...where, status: { not: DriverEarningStatus.REVERSED } },
        _sum: { netAmountMinor: true },
      }),
    ]);

    return {
      items: items.map((item) => ({
        id: item.id,
        transactionType: item.transactionType,
        status: item.status,
        currency: item.currency,
        grossAmount: fromMinorUnits(item.grossAmountMinor),
        commissionAmount: fromMinorUnits(item.commissionAmountMinor),
        netAmount: fromMinorUnits(item.netAmountMinor),
        amount: fromMinorUnits(item.netAmountMinor),
        tripReference: item.tripReference,
        paymentMethod: item.paymentMethod,
        description: item.description,
        bookingId: item.bookingId,
        tripId: item.tripId,
        effectiveAt: item.effectiveAt.toISOString(),
        createdAt: item.createdAt.toISOString(),
      })),
      periodTotal: fromMinorUnits(filteredAgg._sum.netAmountMinor ?? 0),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  /**
   * Returns safe financial transaction detail strictly for the owning driver.
   */
  async getTransactionDetail(driverId: string, transactionId: string) {
    if (!UUID_REGEX.test(transactionId || '')) {
      throw new AppError('Invalid transaction identifier.', 400, 'VALIDATION_ERROR');
    }

    const entry = await prisma.driverEarningLedger.findFirst({
      where: { id: transactionId, driverId },
      include: {
        booking: {
          select: {
            id: true,
            bookingReference: true,
            pickupLocation: true,
            destinationLocation: true,
            completedAt: true,
          },
        },
        trip: {
          select: {
            id: true,
            actualDistanceMeters: true,
            actualDurationSeconds: true,
          },
        },
      },
    });

    if (!entry) {
      throw new AppError('Earning transaction not found.', 404, 'TRANSACTION_NOT_FOUND');
    }

    return {
      id: entry.id,
      transactionType: entry.transactionType,
      status: entry.status,
      currency: entry.currency,
      grossAmount: fromMinorUnits(entry.grossAmountMinor),
      commissionAmount: fromMinorUnits(entry.commissionAmountMinor),
      netAmount: fromMinorUnits(entry.netAmountMinor),
      amount: fromMinorUnits(entry.netAmountMinor),
      tripReference: entry.tripReference || entry.booking?.bookingReference || null,
      paymentMethod: entry.paymentMethod,
      description: entry.description,
      effectiveAt: entry.effectiveAt.toISOString(),
      createdAt: entry.createdAt.toISOString(),
      tripSummary: entry.booking
        ? {
            bookingId: entry.booking.id,
            bookingReference: entry.booking.bookingReference,
            pickupLocation: entry.booking.pickupLocation,
            destinationLocation: entry.booking.destinationLocation,
            completedAt: entry.booking.completedAt?.toISOString() || null,
            distanceMeters: entry.trip?.actualDistanceMeters ?? null,
            durationSeconds: entry.trip?.actualDurationSeconds ?? null,
          }
        : null,
    };
  }
}

export const driverEarningsService = new DriverEarningsService();
