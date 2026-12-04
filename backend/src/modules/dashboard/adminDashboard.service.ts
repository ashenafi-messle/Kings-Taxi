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
} from '@prisma/client';
import { prisma } from '../../core/database/prisma';

export interface DashboardRange {
  from: Date;
  to: Date;
  preset: 'today' | '7d' | '30d' | 'month' | 'custom';
  timezone: 'UTC';
}

function decimalNumber(value: Prisma.Decimal | number | null | undefined): number {
  return value === null || value === undefined ? 0 : Number(value);
}

function formatDateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function buildBuckets(from: Date, to: Date): Array<{ date: string; day: string; start: Date; end: Date }> {
  const buckets: Array<{ date: string; day: string; start: Date; end: Date }> = [];
  const cursor = new Date(Date.UTC(
    from.getUTCFullYear(),
    from.getUTCMonth(),
    from.getUTCDate()
  ));
  const finalDay = new Date(Date.UTC(
    to.getUTCFullYear(),
    to.getUTCMonth(),
    to.getUTCDate()
  ));

  while (cursor <= finalDay) {
    const start = new Date(cursor);
    const end = new Date(cursor);
    end.setUTCDate(end.getUTCDate() + 1);
    buckets.push({
      date: formatDateKey(start),
      day: start.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }),
      start,
      end,
    });
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return buckets;
}

export class AdminDashboardService {
  async getOverview(range: DashboardRange) {
    const period = { gte: range.from, lt: range.to };
    const rideActiveWhere = {
      bookingStatus: BookingStatus.TRIP_STARTED,
    };

    const [
      totalPassengers,
      activePassengers,
      suspendedPassengers,
      pendingPassengers,
      newPassengers,
      totalDrivers,
      approvedDrivers,
      onlineAndAvailableDrivers,
      assignedDrivers,
      offlineDrivers,
      suspendedDrivers,
      activeLiveRides,
      rideRequests,
      completedRides,
      cancelledRides,
      rejectedRides,
      expiredRides,
      partnerHotels,
      totalHotelRooms,
      heritageDestinations,
      heritageTourBookings,
      openSupportTickets,
      totalHotelBookings,
      pendingHotelBookings,
      confirmedHotelBookings,
      cancelledHotelBookings,
      completedHotelBookings,
      totalHeritageBookings,
      pendingHeritageBookings,
      confirmedHeritageBookings,
      cancelledHeritageBookings,
      completedHeritageBookings,
      successfulPayments,
      pendingPaymentAmount,
      failedPayments,
      refundedAmount,
    ] = await Promise.all([
      prisma.passenger.count({ where: { deletedAt: null } }),
      prisma.passenger.count({ where: { deletedAt: null, accountStatus: AccountStatus.ACTIVE } }),
      prisma.passenger.count({ where: { deletedAt: null, accountStatus: AccountStatus.SUSPENDED } }),
      prisma.passenger.count({ where: { deletedAt: null, accountStatus: AccountStatus.PENDING_VERIFICATION } }),
      prisma.passenger.count({ where: { deletedAt: null, createdAt: period } }),

      prisma.driver.count({ where: { deletedAt: null } }),
      prisma.driver.count({
        where: { deletedAt: null, verificationStatus: DriverVerificationStatus.APPROVED, accountStatus: AccountStatus.ACTIVE },
      }),
      prisma.driver.count({
        where: {
          deletedAt: null,
          accountStatus: AccountStatus.ACTIVE,
          verificationStatus: DriverVerificationStatus.APPROVED,
          availabilityStatus: {
            in: [DriverAvailabilityStatus.ONLINE, DriverAvailabilityStatus.AVAILABLE],
          },
        },
      }),
      prisma.driver.count({
        where: {
          deletedAt: null,
          availabilityStatus: { in: [DriverAvailabilityStatus.BUSY, DriverAvailabilityStatus.ON_TRIP] },
        },
      }),
      prisma.driver.count({
        where: { deletedAt: null, availabilityStatus: DriverAvailabilityStatus.OFFLINE },
      }),
      prisma.driver.count({
        where: {
          deletedAt: null,
          OR: [
            { accountStatus: AccountStatus.SUSPENDED },
            { verificationStatus: DriverVerificationStatus.SUSPENDED },
            { verificationStatus: DriverVerificationStatus.REJECTED },
          ],
        },
      }),

      prisma.booking.count({ where: rideActiveWhere }),
      prisma.booking.count({ where: { createdAt: period } }),
      prisma.booking.count({ where: { bookingStatus: BookingStatus.TRIP_COMPLETED, completedAt: period } }),
      prisma.booking.count({ where: { bookingStatus: BookingStatus.CANCELLED, cancelledAt: period } }),
      prisma.booking.count({ where: { bookingStatus: BookingStatus.REJECTED, createdAt: period } }),
      prisma.booking.count({ where: { bookingStatus: BookingStatus.EXPIRED, createdAt: period } }),

      prisma.hotelPartner.count(),
      prisma.hotelRoomType.aggregate({
        where: { status: 'ACTIVE' },
        _sum: { totalInventory: true },
      }).then((result) => Number(result._sum.totalInventory || 0)),
      prisma.heritageSite.count({ where: { status: 'PUBLISHED' } }),
      prisma.heritageTourBooking.count({ where: { createdAt: period } }),
      prisma.supportTicket.count({
        where: { status: { in: ['OPEN', 'IN_PROGRESS', 'WAITING_FOR_PASSENGER'] } },
      }),

      prisma.hotelBooking.count({ where: { createdAt: period } }),
      prisma.hotelBooking.count({ where: { createdAt: period, bookingStatus: HotelBookingStatus.PENDING } }),
      prisma.hotelBooking.count({
        where: {
          createdAt: period,
          bookingStatus: { in: [HotelBookingStatus.CONFIRMED, HotelBookingStatus.CHECKED_IN] },
        },
      }),
      prisma.hotelBooking.count({ where: { createdAt: period, bookingStatus: HotelBookingStatus.CANCELLED } }),
      prisma.hotelBooking.count({ where: { createdAt: period, bookingStatus: HotelBookingStatus.COMPLETED } }),

      prisma.heritageTourBooking.count({ where: { createdAt: period } }),
      prisma.heritageTourBooking.count({ where: { createdAt: period, bookingStatus: HeritageTourBookingStatus.PENDING } }),
      prisma.heritageTourBooking.count({
        where: { createdAt: period, bookingStatus: HeritageTourBookingStatus.CONFIRMED },
      }),
      prisma.heritageTourBooking.count({
        where: { createdAt: period, bookingStatus: HeritageTourBookingStatus.CANCELLED },
      }),
      prisma.heritageTourBooking.count({
        where: { createdAt: period, bookingStatus: HeritageTourBookingStatus.COMPLETED },
      }),

      prisma.payment.aggregate({
        where: {
          paymentStatus: PaymentStatus.SUCCESS,
          OR: [{ paidAt: period }, { paidAt: null, createdAt: period }],
        },
        _sum: { amount: true },
      }).then((result) => decimalNumber(result._sum.amount)),
      prisma.payment.aggregate({
        where: { paymentStatus: PaymentStatus.PENDING, createdAt: period },
        _sum: { amount: true },
      }).then((result) => decimalNumber(result._sum.amount)),
      prisma.payment.count({ where: { paymentStatus: PaymentStatus.FAILED, createdAt: period } }),
      prisma.payment.aggregate({
        where: { paymentStatus: PaymentStatus.REFUNDED, createdAt: period },
        _sum: { amount: true },
      }).then((result) => decimalNumber(result._sum.amount)),
    ]);

    const [
      passengerRegistrations,
      driverRegistrations,
      rideRecords,
      successfulPaymentRecords,
      hotelBookedRooms,
      recentBookings,
      recentTrips,
      recentHotelBookings,
      recentHeritageBookings,
      recentDrivers,
    ] = await Promise.all([
      prisma.passenger.findMany({
        where: { deletedAt: null, createdAt: period },
        select: { createdAt: true },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.driver.findMany({
        where: { deletedAt: null, createdAt: period },
        select: { createdAt: true },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.booking.findMany({
        where: { createdAt: period },
        select: { createdAt: true, bookingStatus: true, completedAt: true },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.payment.findMany({
        where: {
          paymentStatus: PaymentStatus.SUCCESS,
          OR: [{ paidAt: period }, { paidAt: null, createdAt: period }],
        },
        select: {
          amount: true,
          currency: true,
          paymentType: true,
          paidAt: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.hotelBookingRoom.aggregate({
        where: {
          booking: {
            createdAt: period,
            bookingStatus: {
              in: [HotelBookingStatus.CONFIRMED, HotelBookingStatus.CHECKED_IN, HotelBookingStatus.COMPLETED],
            },
          },
        },
        _sum: { quantity: true },
      }).then((result) => Number(result._sum.quantity || 0)),
      prisma.supportTicket.findMany({
        where: { status: { in: ['OPEN', 'IN_PROGRESS', 'WAITING_FOR_PASSENGER'] } },
        select: { id: true, subject: true, priority: true, status: true, createdAt: true, passenger: { select: { fullName: true } } },
        orderBy: { createdAt: 'desc' },
        take: 5,
      }),
      prisma.booking.findMany({
        orderBy: { updatedAt: 'desc' },
        take: 5,
        select: {
          id: true,
          bookingReference: true,
          bookingStatus: true,
          updatedAt: true,
          finalFare: true,
          estimatedFare: true,
          passenger: { select: { fullName: true } },
        },
      }),
      prisma.hotelBooking.findMany({
        orderBy: { createdAt: 'desc' },
        take: 3,
        select: { id: true, bookingReference: true, bookingStatus: true, grandTotal: true, createdAt: true },
      }),
      prisma.heritageTourBooking.findMany({
        orderBy: { createdAt: 'desc' },
        take: 3,
        select: { id: true, bookingReference: true, bookingStatus: true, totalAmount: true, createdAt: true },
      }),
      prisma.driver.findMany({
        where: { deletedAt: null, verificationStatus: DriverVerificationStatus.PENDING },
        orderBy: { createdAt: 'desc' },
        take: 3,
        select: { id: true, fullName: true, createdAt: true },
      }),
    ]);

    const buckets = buildBuckets(range.from, range.to);
    const passengerTrend = buckets.map((bucket) => ({
      date: bucket.date,
      count: passengerRegistrations.filter((item) =>
        item.createdAt >= bucket.start && item.createdAt < bucket.end
      ).length,
    }));
    const driverTrend = buckets.map((bucket) => ({
      date: bucket.date,
      count: driverRegistrations.filter((item) =>
        item.createdAt >= bucket.start && item.createdAt < bucket.end
      ).length,
    }));
    const rideTrend = buckets.map((bucket) => {
      const records = rideRecords.filter((item) =>
        item.createdAt >= bucket.start && item.createdAt < bucket.end
      );
      return {
        date: bucket.date,
        day: bucket.day,
        requests: records.length,
        completed: records.filter((item) => item.bookingStatus === BookingStatus.TRIP_COMPLETED).length,
        cancelled: records.filter((item) => item.bookingStatus === BookingStatus.CANCELLED).length,
      };
    });

    const revenueTrend = buckets.map((bucket) => {
      const records = successfulPaymentRecords.filter((payment) => {
        const effectiveDate = payment.paidAt || payment.createdAt;
        return effectiveDate >= bucket.start && effectiveDate < bucket.end;
      });
      const rideRevenue = records
        .filter((payment) => payment.paymentType === PaymentType.TAXI_RIDE)
        .reduce((sum, payment) => sum + decimalNumber(payment.amount), 0);
      const hotelRevenue = records
        .filter((payment) => payment.paymentType === PaymentType.HOTEL_RESERVATION)
        .reduce((sum, payment) => sum + decimalNumber(payment.amount), 0);
      const heritageRevenue = records
        .filter((payment) => payment.paymentType === PaymentType.HERITAGE_TOUR)
        .reduce((sum, payment) => sum + decimalNumber(payment.amount), 0);
      const totalRevenue = rideRevenue + hotelRevenue + heritageRevenue;
      return {
        date: bucket.date,
        day: bucket.day,
        ridesRevenue: rideRevenue,
        hotelRevenue,
        heritageRevenue,
        totalRevenue,
        completedRides: rideTrend.find((item) => item.date === bucket.date)?.completed || 0,
      };
    });

    const todayStart = new Date();
    todayStart.setUTCHours(0, 0, 0, 0);
    const hourly = await prisma.booking.findMany({
      where: { createdAt: { gte: todayStart, lt: new Date(todayStart.getTime() + 24 * 60 * 60 * 1000) } },
      select: { createdAt: true, bookingStatus: true },
    });
    const hourlyVolume = Array.from({ length: 12 }, (_, index) => {
      const hour = index * 2;
      const start = new Date(todayStart);
      start.setUTCHours(hour, 0, 0, 0);
      const end = new Date(start);
      end.setUTCHours(hour + 2, 0, 0, 0);
      const count = hourly.filter((ride) => ride.createdAt >= start && ride.createdAt < end).length;
      return { hour: `${String(hour).padStart(2, '0')}:00`, rides: count };
    });

    const recentActivity: Array<Record<string, unknown>> = [];
    for (const trip of recentTrips) {
      recentActivity.push({
        id: `ride-${trip.id}`,
        type: 'RIDE_COMPLETED',
        title: trip.bookingStatus === BookingStatus.TRIP_COMPLETED ? 'Ride Completed' : `Ride ${trip.bookingStatus.replaceAll('_', ' ')}`,
        description: `${trip.passenger.fullName}: ${trip.bookingReference}`,
        timestamp: trip.updatedAt.toISOString(),
        amountETB: decimalNumber(trip.finalFare) || decimalNumber(trip.estimatedFare),
        statusBadge: { text: trip.bookingStatus.replaceAll('_', ' '), variant: trip.bookingStatus === BookingStatus.TRIP_COMPLETED ? 'success' : 'gold' },
      });
    }
    for (const hotel of recentHotelBookings) {
      recentActivity.push({
        id: `hotel-${hotel.id}`,
        type: 'HOTEL_BOOKING',
        title: 'Hotel Booking',
        description: hotel.bookingReference,
        timestamp: hotel.createdAt.toISOString(),
        amountETB: decimalNumber(hotel.grandTotal),
        statusBadge: { text: hotel.bookingStatus, variant: 'gold' },
      });
    }
    for (const heritage of recentHeritageBookings) {
      recentActivity.push({
        id: `heritage-${heritage.id}`,
        type: 'HERITAGE_BOOKING',
        title: 'Heritage Tour Booking',
        description: heritage.bookingReference,
        timestamp: heritage.createdAt.toISOString(),
        amountETB: decimalNumber(heritage.totalAmount),
        statusBadge: { text: heritage.bookingStatus, variant: 'gold' },
      });
    }
    for (const driver of recentDrivers) {
      recentActivity.push({
        id: `driver-${driver.id}`,
        type: 'NEW_DRIVER',
        title: 'New Driver Verification Pending',
        description: driver.fullName,
        timestamp: driver.createdAt.toISOString(),
        statusBadge: { text: 'Pending Action', variant: 'warning' },
      });
    }
    for (const ticket of recentBookings) {
      recentActivity.push({
        id: `support-${ticket.id}`,
        type: 'SUPPORT_ALERT',
        title: ticket.subject,
        description: ticket.passenger.fullName,
        timestamp: ticket.createdAt.toISOString(),
        statusBadge: { text: ticket.priority, variant: ticket.priority === 'URGENT' ? 'danger' : 'warning' },
      });
    }
    recentActivity.sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp)));

    const completionRate = rideRequests > 0
      ? Number(((completedRides / rideRequests) * 100).toFixed(2))
      : 0;

    return {
      kpis: {
        activeDrivers: onlineAndAvailableDrivers,
        totalDrivers,
        approvedDrivers,
        driversOnTrip: assignedDrivers,
        offlineDrivers,
        suspendedDrivers,
        registeredPassengers: totalPassengers,
        activePassengers,
        suspendedPassengers,
        pendingPassengers,
        newPassengers,
        activeLiveRides,
        todayCompletedRides: completedRides,
        todayGrossRevenueETB: successfulPayments,
        platformCommissionRevenueETB: 0,
        partnerHotels,
        totalHotelRooms,
        bookedHotelRooms: hotelBookedRooms,
        heritageDestinations,
        heritageTourBookings: heritageTourBookings,
        openSupportTickets,
        rideRequests,
        rejectedRides,
        expiredRides,
        cancelledRides,
        completionRate,
        hotelBookings: {
          total: totalHotelBookings,
          pending: pendingHotelBookings,
          confirmed: confirmedHotelBookings,
          cancelled: cancelledHotelBookings,
          completed: completedHotelBookings,
        },
        heritageBookings: {
          total: totalHeritageBookings,
          pending: pendingHeritageBookings,
          confirmed: confirmedHeritageBookings,
          cancelled: cancelledHeritageBookings,
          completed: completedHeritageBookings,
        },
        financials: {
          successfulPaymentAmount: successfulPayments,
          pendingPaymentAmount,
          failedPayments,
          refundedAmount,
          currency: 'ETB',
        },
      },
      trends: {
        revenue: revenueTrend,
        passengerRegistrations: passengerTrend,
        driverRegistrations: driverTrend,
        rides: rideTrend,
        hourlyVolume,
      },
      driverDistribution: [
        { name: 'Online & Available', count: onlineAndAvailableDrivers, color: '#15803D' },
        { name: 'On Active Trip', count: assignedDrivers, color: '#E9B83F' },
        { name: 'Offline', count: offlineDrivers, color: '#77736A' },
        { name: 'Under Review / Suspended', count: suspendedDrivers, color: '#B91C1C' },
      ],
      recentActivity,
      systemHealth: [
        {
          id: 'db_cluster',
          name: 'PostgreSQL Database & Storage',
          status: 'OPERATIONAL',
          latencyMs: 0,
          uptimePercentage: 'Available',
          lastChecked: 'Just now',
        },
      ],
      metadata: {
        preset: range.preset,
        timezone: range.timezone,
        from: range.from.toISOString(),
        to: range.to.toISOString(),
        rideCompletionRateDefinition: 'Completed rides in period divided by ride requests in period.',
        activeRideDefinition: 'Booking status TRIP_STARTED, matching the Live Ride Monitor.',
        financialDefinition: 'Successful Payment records only; pending, failed, and refunded values remain separate.',
      },
    };
  }
}

export const adminDashboardService = new AdminDashboardService();
