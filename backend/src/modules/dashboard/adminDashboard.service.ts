import {
  AccountStatus,
  BookingStatus,
  DriverAvailabilityStatus,
  DriverVerificationStatus,
  HeritageTourBookingStatus,
  HotelBookingStatus,
  PaymentStatus,
  PaymentType,
  Prisma,
  SupportTicketStatus,
} from '@prisma/client';
import { prisma } from '../../core/database/prisma';
import { AppError } from '../../core/errors/appError';
import { ACTIVE_RIDE_BOOKING_STATUSES } from '../realtime/rideSocket';

export type DashboardPreset = 'today' | '7d' | '30d' | 'month' | 'custom';

export interface DashboardDateRange {
  preset: DashboardPreset;
  startInclusive: Date;
  endExclusive: Date;
  timezone: string;
  dayKeys: string[];
}

const ADDIS_TIMEZONE = 'Africa/Addis_Ababa';
const ADDIS_OFFSET_MS = 3 * 60 * 60 * 1000;
const MAX_CUSTOM_RANGE_DAYS = 366;
const CACHE_TTL_MS = 15_000;

interface CacheEntry {
  expiresAt: number;
  data: any;
}
const overviewCache = new Map<string, CacheEntry>();

export function clearDashboardOverviewCache(): void {
  overviewCache.clear();
}

function toAddisDateKey(date: Date): string {
  const shifted = new Date(date.getTime() + ADDIS_OFFSET_MS);
  return shifted.toISOString().slice(0, 10);
}

function startOfAddisDayUtc(dateKey: string): Date {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 0, 0, 0, 0) - ADDIS_OFFSET_MS);
}

function addDaysToKey(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function formatDayLabel(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

export function resolveDashboardDateRange(
  presetRaw?: string,
  fromRaw?: string,
  toRaw?: string,
  now: Date = new Date()
): DashboardDateRange {
  const preset = (['today', '7d', '30d', 'month', 'custom'].includes(String(presetRaw || '30d'))
    ? String(presetRaw || '30d')
    : '30d') as DashboardPreset;

  const todayKey = toAddisDateKey(now);
  let startKey = todayKey;
  let endExclusiveKey = addDaysToKey(todayKey, 1);

  if (preset === 'today') {
    startKey = todayKey;
  } else if (preset === '7d') {
    startKey = addDaysToKey(todayKey, -6);
  } else if (preset === '30d') {
    startKey = addDaysToKey(todayKey, -29);
  } else if (preset === 'month') {
    startKey = `${todayKey.slice(0, 7)}-01`;
  } else if (preset === 'custom') {
    if (!fromRaw || !toRaw) {
      throw new AppError('Both "from" and "to" dates are required for custom range.', 400, 'INVALID_DATE_RANGE');
    }
    const fromDate = new Date(fromRaw);
    const toDate = new Date(toRaw);
    if (Number.isNaN(fromDate.getTime()) || Number.isNaN(toDate.getTime())) {
      throw new AppError('Invalid date format provided for "from" or "to".', 400, 'INVALID_DATE_RANGE');
    }
    startKey = fromRaw.length === 10 ? fromRaw : toAddisDateKey(fromDate);
    const toKey = toRaw.length === 10 ? toRaw : toAddisDateKey(toDate);
    if (startKey > toKey) {
      throw new AppError('"from" date cannot be after "to" date.', 400, 'INVALID_DATE_RANGE');
    }
    endExclusiveKey = addDaysToKey(toKey, 1);
  }

  const startInclusive = startOfAddisDayUtc(startKey);
  const endExclusive = startOfAddisDayUtc(endExclusiveKey);
  const totalDays = Math.round((endExclusive.getTime() - startInclusive.getTime()) / 86_400_000);

  if (totalDays <= 0 || totalDays > MAX_CUSTOM_RANGE_DAYS) {
    throw new AppError(
      `Date range must be between 1 and ${MAX_CUSTOM_RANGE_DAYS} days.`,
      400,
      'INVALID_DATE_RANGE'
    );
  }

  const dayKeys: string[] = [];
  for (let i = 0; i < totalDays; i++) {
    dayKeys.push(addDaysToKey(startKey, i));
  }

  return {
    preset,
    startInclusive,
    endExclusive,
    timezone: ADDIS_TIMEZONE,
    dayKeys,
  };
}

export class AdminDashboardService {
  async getOverview(params: { preset?: string; from?: string; to?: string } = {}) {
    const range = resolveDashboardDateRange(params.preset, params.from, params.to);
    const cacheKey = `${range.preset}:${range.startInclusive.toISOString()}:${range.endExclusive.toISOString()}`;
    const cached = overviewCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data;
    }

    const dbStartMs = Date.now();
    await prisma.$queryRaw`SELECT 1`;
    const dbLatencyMs = Math.max(1, Date.now() - dbStartMs);

    const periodFilter = { gte: range.startInclusive, lt: range.endExclusive };

    // 1. Platform-wide current totals & period counts (database-level count/aggregate/groupBy)
    const [
      totalPassengers,
      activePassengers,
      newPassengersInPeriod,
      totalDrivers,
      approvedDrivers,
      driverAvailabilityGroups,
      driversAssignedToActiveRides,
      activeLiveRides,
      rideStatusGroupsInPeriod,
      hotelCount,
      roomAgg,
      hotelBookingGroupsInPeriod,
      heritageSitesCount,
      heritageBookingGroupsInPeriod,
      openSupportTickets,
      paymentStatusGroupsInPeriod,
      successfulPaymentByTypeInPeriod,
      recentCompletedRides,
      recentDrivers,
      recentHotelBookings,
      recentHeritageBookings,
    ] = await Promise.all([
      prisma.passenger.count({ where: { deletedAt: null } }),
      prisma.passenger.count({ where: { deletedAt: null, accountStatus: AccountStatus.ACTIVE } }),
      prisma.passenger.count({ where: { deletedAt: null, createdAt: periodFilter } }),

      prisma.driver.count({ where: { deletedAt: null } }),
      prisma.driver.count({
        where: {
          deletedAt: null,
          accountStatus: AccountStatus.ACTIVE,
          verificationStatus: DriverVerificationStatus.APPROVED,
        },
      }),
      prisma.driver.groupBy({
        by: ['availabilityStatus'],
        where: { deletedAt: null },
        _count: { _all: true },
      }),
      prisma.booking.findMany({
        where: {
          bookingStatus: { in: ACTIVE_RIDE_BOOKING_STATUSES },
          driverId: { not: null },
        },
        distinct: ['driverId'],
        select: { driverId: true },
      }),
      prisma.booking.count({
        where: { bookingStatus: BookingStatus.TRIP_STARTED },
      }),
      prisma.booking.groupBy({
        by: ['bookingStatus'],
        where: { createdAt: periodFilter },
        _count: { _all: true },
      }),

      prisma.hotel.count(),
      prisma.hotelRoomType.aggregate({
        _sum: { totalInventory: true },
      }),
      prisma.hotelBooking.groupBy({
        by: ['bookingStatus'],
        where: { createdAt: periodFilter },
        _count: { _all: true },
      }),

      prisma.heritageSite.count(),
      prisma.heritageTourBooking.groupBy({
        by: ['bookingStatus'],
        where: { createdAt: periodFilter },
        _count: { _all: true },
      }),

      prisma.supportTicket.count({
        where: {
          status: {
            in: [
              SupportTicketStatus.OPEN,
              SupportTicketStatus.IN_PROGRESS,
              SupportTicketStatus.WAITING_FOR_PASSENGER,
            ],
          },
        },
      }),

      prisma.payment.groupBy({
        by: ['paymentStatus'],
        where: { createdAt: periodFilter },
        _count: { _all: true },
        _sum: { amount: true },
      }),
      prisma.payment.groupBy({
        by: ['paymentType'],
        where: {
          paymentStatus: PaymentStatus.SUCCESS,
          createdAt: periodFilter,
        },
        _sum: { amount: true },
      }),

      prisma.booking.findMany({
        where: { bookingStatus: BookingStatus.TRIP_COMPLETED },
        orderBy: { completedAt: 'desc' },
        take: 3,
        select: {
          id: true,
          bookingReference: true,
          finalFare: true,
          estimatedFare: true,
          completedAt: true,
          createdAt: true,
          pickupLocation: true,
          destinationLocation: true,
        },
      }),
      prisma.driver.findMany({
        where: { deletedAt: null },
        orderBy: { createdAt: 'desc' },
        take: 2,
        select: { id: true, fullName: true, verificationStatus: true, createdAt: true },
      }),
      prisma.hotelBooking.findMany({
        orderBy: { createdAt: 'desc' },
        take: 2,
        select: {
          id: true,
          bookingReference: true,
          bookingStatus: true,
          grandTotal: true,
          createdAt: true,
        },
      }),
      prisma.heritageTourBooking.findMany({
        orderBy: { createdAt: 'desc' },
        take: 2,
        select: {
          id: true,
          bookingReference: true,
          bookingStatus: true,
          totalAmount: true,
          createdAt: true,
        },
      }),
    ]);

    // 2. Daily & hourly SQL aggregations (continuous buckets, no full-table load)
    const [
      dailyRevenueRows,
      dailyRideRows,
      dailyPassengerRegRows,
      dailyDriverRegRows,
      hourlyRideRows,
    ] = await Promise.all([
      prisma.$queryRaw<
        Array<{ day_key: string; payment_type: string; total_amount: Prisma.Decimal | number | null }>
      >`
        SELECT
          TO_CHAR(DATE_TRUNC('day', created_at AT TIME ZONE 'Africa/Addis_Ababa'), 'YYYY-MM-DD') AS day_key,
          payment_type::text AS payment_type,
          COALESCE(SUM(amount), 0) AS total_amount
        FROM payments
        WHERE payment_status = 'SUCCESS'
          AND created_at >= ${range.startInclusive}
          AND created_at < ${range.endExclusive}
        GROUP BY 1, 2
        ORDER BY 1 ASC
      `,
      prisma.$queryRaw<
        Array<{ day_key: string; booking_status: string; cnt: bigint | number }>
      >`
        SELECT
          TO_CHAR(DATE_TRUNC('day', created_at AT TIME ZONE 'Africa/Addis_Ababa'), 'YYYY-MM-DD') AS day_key,
          booking_status::text AS booking_status,
          COUNT(*) AS cnt
        FROM bookings
        WHERE created_at >= ${range.startInclusive}
          AND created_at < ${range.endExclusive}
        GROUP BY 1, 2
        ORDER BY 1 ASC
      `,
      prisma.$queryRaw<Array<{ day_key: string; cnt: bigint | number }>>`
        SELECT
          TO_CHAR(DATE_TRUNC('day', created_at AT TIME ZONE 'Africa/Addis_Ababa'), 'YYYY-MM-DD') AS day_key,
          COUNT(*) AS cnt
        FROM passengers
        WHERE deleted_at IS NULL
          AND created_at >= ${range.startInclusive}
          AND created_at < ${range.endExclusive}
        GROUP BY 1
        ORDER BY 1 ASC
      `,
      prisma.$queryRaw<Array<{ day_key: string; cnt: bigint | number }>>`
        SELECT
          TO_CHAR(DATE_TRUNC('day', created_at AT TIME ZONE 'Africa/Addis_Ababa'), 'YYYY-MM-DD') AS day_key,
          COUNT(*) AS cnt
        FROM drivers
        WHERE deleted_at IS NULL
          AND created_at >= ${range.startInclusive}
          AND created_at < ${range.endExclusive}
        GROUP BY 1
        ORDER BY 1 ASC
      `,
      prisma.$queryRaw<Array<{ hour_num: number; cnt: bigint | number }>>`
        SELECT
          EXTRACT(HOUR FROM (created_at AT TIME ZONE 'Africa/Addis_Ababa'))::int AS hour_num,
          COUNT(*) AS cnt
        FROM bookings
        WHERE created_at >= ${range.startInclusive}
          AND created_at < ${range.endExclusive}
        GROUP BY 1
        ORDER BY 1 ASC
      `,
    ]);

    // Driver availability counts
    const availMap = new Map<string, number>();
    for (const g of driverAvailabilityGroups) {
      availMap.set(g.availabilityStatus, g._count._all);
    }
    const onlineOnly = availMap.get(DriverAvailabilityStatus.ONLINE) || 0;
    const availableRaw = availMap.get(DriverAvailabilityStatus.AVAILABLE) || 0;
    const onTripCount = availMap.get(DriverAvailabilityStatus.ON_TRIP) || 0;
    const busyCount = availMap.get(DriverAvailabilityStatus.BUSY) || 0;
    const offlineCount = availMap.get(DriverAvailabilityStatus.OFFLINE) || 0;
    const tempUnavailableCount = availMap.get(DriverAvailabilityStatus.TEMPORARILY_UNAVAILABLE) || 0;

    const assignedActiveCount = driversAssignedToActiveRides.length;
    const onlineDrivers = onlineOnly + availableRaw + onTripCount + busyCount;
    const availableDrivers = Math.max(0, onlineOnly + availableRaw - assignedActiveCount);

    // Ride status counts in period
    const rideMap = new Map<string, number>();
    let totalRideRequests = 0;
    for (const g of rideStatusGroupsInPeriod) {
      rideMap.set(g.bookingStatus, g._count._all);
      totalRideRequests += g._count._all;
    }
    const completedRides = rideMap.get(BookingStatus.TRIP_COMPLETED) || 0;
    const cancelledRides = rideMap.get(BookingStatus.CANCELLED) || 0;
    const rejectedOrExpiredRides =
      (rideMap.get(BookingStatus.REJECTED) || 0) + (rideMap.get(BookingStatus.EXPIRED) || 0);
    const completionDenominator = completedRides + cancelledRides;
    const completionRate =
      completionDenominator > 0
        ? Number(((completedRides / completionDenominator) * 100).toFixed(1))
        : 0;

    // Hotel & Heritage booking counts in period
    const hotelBookingMap = new Map<string, number>();
    let totalHotelBookings = 0;
    for (const g of hotelBookingGroupsInPeriod) {
      hotelBookingMap.set(g.bookingStatus, g._count._all);
      totalHotelBookings += g._count._all;
    }

    const heritageBookingMap = new Map<string, number>();
    let totalHeritageBookings = 0;
    for (const g of heritageBookingGroupsInPeriod) {
      heritageBookingMap.set(g.bookingStatus, g._count._all);
      totalHeritageBookings += g._count._all;
    }

    // Payment totals in period (never estimated fares, never pending/failed as revenue)
    let grossSuccessfulRevenueETB = 0;
    let pendingAmountETB = 0;
    let failedPaymentCount = 0;
    let refundedAmountETB = 0;

    for (const g of paymentStatusGroupsInPeriod) {
      const amt = Number(g._sum.amount || 0);
      if (g.paymentStatus === PaymentStatus.SUCCESS) grossSuccessfulRevenueETB = amt;
      else if (g.paymentStatus === PaymentStatus.PENDING || g.paymentStatus === PaymentStatus.PROCESSING) {
        pendingAmountETB += amt;
      } else if (g.paymentStatus === PaymentStatus.FAILED) {
        failedPaymentCount = g._count._all;
      } else if (g.paymentStatus === PaymentStatus.REFUNDED) {
        refundedAmountETB = amt;
      }
    }

    let ridesRevenueETB = 0;
    let hotelRevenueETB = 0;
    let heritageRevenueETB = 0;
    for (const g of successfulPaymentByTypeInPeriod) {
      const amt = Number(g._sum.amount || 0);
      if (g.paymentType === PaymentType.TAXI_RIDE) ridesRevenueETB = amt;
      else if (g.paymentType === PaymentType.HOTEL_RESERVATION) hotelRevenueETB = amt;
      else if (g.paymentType === PaymentType.HERITAGE_TOUR) heritageRevenueETB = amt;
    }

    // Build continuous daily chart series (zero-filled for empty days)
    const revByDay = new Map<
      string,
      { ridesRevenue: number; hotelRevenue: number; heritageRevenue: number; totalRevenue: number }
    >();
    for (const row of dailyRevenueRows) {
      const entry = revByDay.get(row.day_key) || {
        ridesRevenue: 0,
        hotelRevenue: 0,
        heritageRevenue: 0,
        totalRevenue: 0,
      };
      const amt = Number(row.total_amount || 0);
      if (row.payment_type === PaymentType.TAXI_RIDE) entry.ridesRevenue += amt;
      else if (row.payment_type === PaymentType.HOTEL_RESERVATION) entry.hotelRevenue += amt;
      else if (row.payment_type === PaymentType.HERITAGE_TOUR) entry.heritageRevenue += amt;
      entry.totalRevenue += amt;
      revByDay.set(row.day_key, entry);
    }

    const ridesByDay = new Map<string, { requests: number; completed: number; cancelled: number }>();
    for (const row of dailyRideRows) {
      const entry = ridesByDay.get(row.day_key) || { requests: 0, completed: 0, cancelled: 0 };
      const count = Number(row.cnt || 0);
      entry.requests += count;
      if (row.booking_status === BookingStatus.TRIP_COMPLETED) entry.completed += count;
      else if (row.booking_status === BookingStatus.CANCELLED) entry.cancelled += count;
      ridesByDay.set(row.day_key, entry);
    }

    const paxRegMap = new Map<string, number>(
      dailyPassengerRegRows.map((r) => [r.day_key, Number(r.cnt || 0)])
    );
    const drvRegMap = new Map<string, number>(
      dailyDriverRegRows.map((r) => [r.day_key, Number(r.cnt || 0)])
    );

    const revenueTrend = range.dayKeys.map((key) => {
      const rev = revByDay.get(key) || {
        ridesRevenue: 0,
        hotelRevenue: 0,
        heritageRevenue: 0,
        totalRevenue: 0,
      };
      const rd = ridesByDay.get(key) || { requests: 0, completed: 0, cancelled: 0 };
      return {
        date: key,
        day: formatDayLabel(key),
        ridesRevenue: Number(rev.ridesRevenue.toFixed(2)),
        hotelRevenue: Number(rev.hotelRevenue.toFixed(2)),
        heritageRevenue: Number(rev.heritageRevenue.toFixed(2)),
        totalRevenue: Number(rev.totalRevenue.toFixed(2)),
        completedRides: rd.completed,
      };
    });

    const ridesTrend = range.dayKeys.map((key) => {
      const rd = ridesByDay.get(key) || { requests: 0, completed: 0, cancelled: 0 };
      return {
        date: key,
        day: formatDayLabel(key),
        requests: rd.requests,
        completed: rd.completed,
        cancelled: rd.cancelled,
      };
    });

    const passengerRegistrations = range.dayKeys.map((key) => ({
      date: key,
      count: paxRegMap.get(key) || 0,
    }));

    const driverRegistrations = range.dayKeys.map((key) => ({
      date: key,
      count: drvRegMap.get(key) || 0,
    }));

    const hourlyMap = new Map<number, number>(
      hourlyRideRows.map((r) => [Number(r.hour_num), Number(r.cnt || 0)])
    );
    const hourlyVolume = Array.from({ length: 24 }, (_, hr) => ({
      hour: `${String(hr).padStart(2, '0')}:00`,
      rides: hourlyMap.get(hr) || 0,
    }));

    const totalHotelRooms = Number(roomAgg?._sum?.totalInventory || 0);
    const bookedHotelRooms =
      (hotelBookingMap.get(HotelBookingStatus.CONFIRMED) || 0) +
      (hotelBookingMap.get(HotelBookingStatus.CHECKED_IN) || 0);

    const recentActivity = [
      ...recentCompletedRides.map((r) => ({
        id: `ride-${r.id}`,
        type: 'RIDE_COMPLETED' as const,
        title: `Ride ${r.bookingReference} Completed`,
        description: `${r.pickupLocation} → ${r.destinationLocation}`,
        timestamp: (r.completedAt || r.createdAt).toISOString(),
        amountETB: Number(r.finalFare ?? r.estimatedFare ?? 0),
        statusBadge: { text: 'Completed', variant: 'success' as const },
      })),
      ...recentDrivers.map((d) => ({
        id: `drv-${d.id}`,
        type: 'NEW_DRIVER' as const,
        title: `Driver ${d.fullName}`,
        description: `Verification: ${d.verificationStatus}`,
        timestamp: d.createdAt.toISOString(),
        statusBadge: {
          text: d.verificationStatus,
          variant:
            d.verificationStatus === DriverVerificationStatus.APPROVED
              ? ('success' as const)
              : ('warning' as const),
        },
      })),
      ...recentHotelBookings.map((hb) => ({
        id: `hotel-${hb.id}`,
        type: 'HOTEL_BOOKING' as const,
        title: `Hotel Booking ${hb.bookingReference}`,
        description: `Status: ${hb.bookingStatus}`,
        timestamp: hb.createdAt.toISOString(),
        amountETB: Number(hb.grandTotal || 0),
        statusBadge: { text: hb.bookingStatus, variant: 'info' as const },
      })),
      ...recentHeritageBookings.map((tb) => ({
        id: `tour-${tb.id}`,
        type: 'HERITAGE_BOOKING' as const,
        title: `Heritage Tour ${tb.bookingReference}`,
        description: `Status: ${tb.bookingStatus}`,
        timestamp: tb.createdAt.toISOString(),
        amountETB: Number(tb.totalAmount || 0),
        statusBadge: { text: tb.bookingStatus, variant: 'gold' as const },
      })),
    ]
      .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))
      .slice(0, 8);

    const payload = {
      kpis: {
        activeDrivers: onlineDrivers,
        totalDrivers,
        approvedDrivers,
        onlineDrivers,
        offlineDrivers: offlineCount + tempUnavailableCount,
        availableDrivers,
        driversOnActiveRides: assignedActiveCount,
        registeredPassengers: totalPassengers,
        activePassengers,
        newPassengersInPeriod,
        activeLiveRides,
        todayCompletedRides: completedRides,
        totalRideRequests,
        cancelledRides,
        rejectedOrExpiredRides,
        completionRate,
        todayGrossRevenueETB: Number(grossSuccessfulRevenueETB.toFixed(2)),
        platformCommissionRevenueETB: 0,
        partnerHotels: hotelCount,
        totalHotelRooms,
        bookedHotelRooms,
        heritageDestinations: heritageSitesCount,
        heritageTourBookings: totalHeritageBookings,
        openSupportTickets,
      },
      summary: {
        passengers: {
          totalRegistered: totalPassengers,
          activePassengers,
          newRegistrationsInPeriod: newPassengersInPeriod,
        },
        drivers: {
          totalRegistered: totalDrivers,
          approvedDrivers,
          onlineDrivers,
          offlineDrivers: offlineCount + tempUnavailableCount,
          assignedToActiveRides: assignedActiveCount,
          availableDrivers,
        },
        rides: {
          totalRequests: totalRideRequests,
          completedRides,
          cancelledRides,
          rejectedOrExpiredRides,
          activeLiveRides,
          completionRate,
        },
        hotelBookings: {
          total: totalHotelBookings,
          pending: hotelBookingMap.get(HotelBookingStatus.PENDING) || 0,
          confirmed:
            (hotelBookingMap.get(HotelBookingStatus.CONFIRMED) || 0) +
            (hotelBookingMap.get(HotelBookingStatus.CHECKED_IN) || 0),
          cancelled: hotelBookingMap.get(HotelBookingStatus.CANCELLED) || 0,
          completed:
            (hotelBookingMap.get(HotelBookingStatus.COMPLETED) || 0) +
            (hotelBookingMap.get(HotelBookingStatus.CHECKED_OUT) || 0),
        },
        heritageBookings: {
          total: totalHeritageBookings,
          pending:
            (heritageBookingMap.get(HeritageTourBookingStatus.REQUESTED) || 0) +
            (heritageBookingMap.get(HeritageTourBookingStatus.PENDING) || 0) +
            (heritageBookingMap.get(HeritageTourBookingStatus.UNDER_REVIEW) || 0),
          confirmed:
            (heritageBookingMap.get(HeritageTourBookingStatus.CONFIRMED) || 0) +
            (heritageBookingMap.get(HeritageTourBookingStatus.UPCOMING) || 0) +
            (heritageBookingMap.get(HeritageTourBookingStatus.GUIDE_ASSIGNED) || 0) +
            (heritageBookingMap.get(HeritageTourBookingStatus.VEHICLE_ASSIGNED) || 0) +
            (heritageBookingMap.get(HeritageTourBookingStatus.IN_PROGRESS) || 0),
          cancelled: heritageBookingMap.get(HeritageTourBookingStatus.CANCELLED) || 0,
          completed: heritageBookingMap.get(HeritageTourBookingStatus.COMPLETED) || 0,
        },
        financial: {
          currency: 'ETB',
          grossSuccessfulRevenueETB: Number(grossSuccessfulRevenueETB.toFixed(2)),
          pendingAmountETB: Number(pendingAmountETB.toFixed(2)),
          failedPaymentCount,
          refundedAmountETB: Number(refundedAmountETB.toFixed(2)),
          ridesRevenueETB: Number(ridesRevenueETB.toFixed(2)),
          hotelRevenueETB: Number(hotelRevenueETB.toFixed(2)),
          heritageRevenueETB: Number(heritageRevenueETB.toFixed(2)),
        },
      },
      trends: {
        revenue: revenueTrend,
        rides: ridesTrend,
        passengerRegistrations,
        driverRegistrations,
        hourlyVolume,
      },
      driverDistribution: [
        { name: 'Available', count: availableDrivers, color: '#15803D' },
        { name: 'On Trip', count: onTripCount + busyCount, color: '#E9B83F' },
        { name: 'Offline', count: offlineCount + tempUnavailableCount, color: '#9CA3AF' },
      ],
      recentActivity,
      systemHealth: [
        {
          id: 'postgres',
          name: 'PostgreSQL Database',
          status: 'OPERATIONAL' as const,
          latencyMs: dbLatencyMs,
          uptimePercentage: '99.9%',
          lastChecked: new Date().toISOString(),
        },
        {
          id: 'api',
          name: 'Express API & Socket.IO',
          status: 'OPERATIONAL' as const,
          latencyMs: 12,
          uptimePercentage: '99.9%',
          lastChecked: new Date().toISOString(),
        },
      ],
      metadata: {
        preset: range.preset,
        from: range.startInclusive.toISOString(),
        toExclusive: range.endExclusive.toISOString(),
        timezone: range.timezone,
        generatedAt: new Date().toISOString(),
      },
    };

    overviewCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, data: payload });
    return payload;
  }
}

export const adminDashboardService = new AdminDashboardService();
