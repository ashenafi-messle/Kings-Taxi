import { BookingStatus, PaymentMethod, PaymentStatus, Prisma } from '@prisma/client';
import { prisma } from '../../core/database/prisma';
import { auditService } from '../../core/audit/audit.service';
import { ActorType } from '@prisma/client';

export interface AdminRideHistoryQuery {
  page: number;
  limit: number;
  status?: string;
  search?: string;
  passengerId?: string;
  driverId?: string;
  subcityId?: string;
  paymentMethod?: string;
  paymentStatus?: string;
  fromDate?: Date;
  toDate?: Date;
  sortBy: 'createdAt' | 'startedAt' | 'completedAt' | 'cancelledAt';
  sortOrder: 'asc' | 'desc';
}

const TERMINAL_STATUSES: BookingStatus[] = [
  BookingStatus.TRIP_COMPLETED,
  BookingStatus.CANCELLED,
  BookingStatus.REJECTED,
  BookingStatus.EXPIRED,
];

function dateBoundaryFilter(fromDate?: Date, toDate?: Date): Prisma.DateTimeFilter | undefined {
  if (!fromDate && !toDate) return undefined;
  return {
    ...(fromDate ? { gte: fromDate } : {}),
    ...(toDate ? { lte: toDate } : {}),
  };
}

function buildWhere(query: AdminRideHistoryQuery): Prisma.BookingWhereInput {
  const and: Prisma.BookingWhereInput[] = [];

  if (query.status && query.status !== 'ALL') {
    and.push({ bookingStatus: query.status as BookingStatus });
  } else {
    and.push({ bookingStatus: { in: TERMINAL_STATUSES } });
  }

  if (query.passengerId) and.push({ passengerId: query.passengerId });
  if (query.driverId) and.push({ driverId: query.driverId });
  if (query.subcityId) and.push({ subcityId: query.subcityId });

  if (query.search) {
    and.push({
      OR: [
        { bookingReference: { contains: query.search, mode: 'insensitive' } },
        { passenger: { fullName: { contains: query.search, mode: 'insensitive' } } },
        { passenger: { phoneNumber: { contains: query.search, mode: 'insensitive' } } },
        { passengerContactPhone: { contains: query.search, mode: 'insensitive' } },
        { driver: { fullName: { contains: query.search, mode: 'insensitive' } } },
        { driver: { phoneNumber: { contains: query.search, mode: 'insensitive' } } },
        { vehicle: { plateNumber: { contains: query.search, mode: 'insensitive' } } },
      ],
    });
  }

  const createdAt = dateBoundaryFilter(query.fromDate, query.toDate);
  if (createdAt) and.push({ createdAt });

  if (query.paymentMethod) {
    and.push({ payment: { is: { paymentMethod: query.paymentMethod as PaymentMethod } } });
  }
  if (query.paymentStatus) {
    and.push({ payment: { is: { paymentStatus: query.paymentStatus as PaymentStatus } } });
  }

  return and.length ? { AND: and } : {};
}

function decimalToNumber(value: Prisma.Decimal | number | null | undefined): number {
  return value === null || value === undefined ? 0 : Number(value);
}

function mapRideStatus(status: BookingStatus): string {
  if (status === BookingStatus.TRIP_COMPLETED) return 'COMPLETED';
  if (status === BookingStatus.CANCELLED) return 'CANCELLED';
  if (status === BookingStatus.REJECTED) return 'REJECTED';
  if (status === BookingStatus.EXPIRED) return 'EXPIRED';
  return status;
}

function mapPaymentStatus(status: PaymentStatus | undefined): 'PAID' | 'PENDING' | 'REFUNDED' | 'FAILED' {
  if (status === PaymentStatus.SUCCESS) return 'PAID';
  if (status === PaymentStatus.REFUNDED) return 'REFUNDED';
  if (status === PaymentStatus.FAILED) return 'FAILED';
  return 'PENDING';
}

function mapPaymentMethod(method: PaymentMethod | undefined): 'CASH' | 'TELEBIRR' | 'CBE_BIRR' | 'CHAPA' {
  return method === PaymentMethod.CASH
    ? 'CASH'
    : method === PaymentMethod.TELEBIRR
      ? 'TELEBIRR'
      : method === PaymentMethod.CBE_BIRR
        ? 'CBE_BIRR'
        : 'CHAPA';
}

const rideSelect = {
  id: true,
  bookingReference: true,
  bookingStatus: true,
  passengerId: true,
  passengerContactPhone: true,
  driverId: true,
  vehicleId: true,
  pickupLocation: true,
  destinationLocation: true,
  pickupLatitude: true,
  pickupLongitude: true,
  destinationLatitude: true,
  destinationLongitude: true,
  subcityId: true,
  estimatedDistanceMeters: true,
  estimatedDurationSeconds: true,
  estimatedFare: true,
  finalFare: true,
  currency: true,
  acceptedAt: true,
  startedAt: true,
  completedAt: true,
  cancelledAt: true,
  cancelledBy: true,
  cancellationReason: true,
  rejectedAt: true,
  rejectionReason: true,
  expiresAt: true,
  createdAt: true,
  updatedAt: true,
  passenger: {
    select: { id: true, fullName: true, phoneNumber: true, profileImage: true },
  },
  driver: {
    select: { id: true, fullName: true, phoneNumber: true, profileImage: true, rating: true },
  },
  vehicle: {
    select: { id: true, plateNumber: true, make: true, vehicleModel: true, vehicleColor: true, vehicleType: true },
  },
  subcity: { select: { id: true, name: true, slug: true } },
  trip: {
    select: {
      id: true,
      startedAt: true,
      completedAt: true,
      actualDistanceMeters: true,
      actualDurationSeconds: true,
      fareAmount: true,
    },
  },
  payment: {
    select: {
      id: true,
      amount: true,
      currency: true,
      paymentMethod: true,
      paymentStatus: true,
      transactionReference: true,
      gatewayReference: true,
      paidAt: true,
    },
  },
  fareSnapshot: {
    select: { finalFare: true, actualDistanceMeters: true, durationSeconds: true, currency: true },
  },
} satisfies Prisma.BookingSelect;

function mapRideRecord(record: Prisma.BookingGetPayload<{ select: typeof rideSelect }>) {
  const distanceMeters =
    record.fareSnapshot?.actualDistanceMeters ??
    record.trip?.actualDistanceMeters ??
    record.estimatedDistanceMeters ??
    0;
  const durationSeconds =
    record.fareSnapshot?.durationSeconds ??
    record.trip?.actualDurationSeconds ??
    record.estimatedDurationSeconds ??
    0;
  const finalFare =
    decimalToNumber(record.fareSnapshot?.finalFare) ||
    decimalToNumber(record.trip?.fareAmount) ||
    decimalToNumber(record.finalFare) ||
    decimalToNumber(record.estimatedFare);

  return {
    id: record.id,
    rideReference: record.bookingReference,
    passengerId: record.passenger.id,
    passengerName: record.passenger.fullName,
    passengerPhone: record.passengerContactPhone || record.passenger.phoneNumber || '',
    passengerAvatar: record.passenger.profileImage || undefined,
    driverId: record.driver?.id || '',
    driverName: record.driver?.fullName || 'Unassigned',
    driverPhone: record.driver?.phoneNumber || '',
    driverAvatar: record.driver?.profileImage || undefined,
    driverRating: Number(record.driver?.rating ?? 0),
    vehicleId: record.vehicle?.id || '',
    vehiclePlate: record.vehicle?.plateNumber || 'Pending',
    vehicleModel: [record.vehicle?.make, record.vehicle?.vehicleModel].filter(Boolean).join(' ') || 'Taxi',
    vehicleColor: record.vehicle?.vehicleColor || '',
    vehicleCategory: record.vehicle?.vehicleType || 'STANDARD_SEDAN',
    subcityName: record.subcity?.name || undefined,
    pickupLocation: {
      title: record.pickupLocation,
      address: record.pickupLocation,
      latitude: record.pickupLatitude,
      longitude: record.pickupLongitude,
    },
    destinationLocation: {
      title: record.destinationLocation,
      address: record.destinationLocation,
      latitude: record.destinationLatitude,
      longitude: record.destinationLongitude,
    },
    currentDriverLocation: null,
    recordedRoute: [],
    startTime: record.startedAt?.toISOString() || record.acceptedAt?.toISOString() || record.createdAt.toISOString(),
    endTime: record.completedAt?.toISOString() || record.cancelledAt?.toISOString() || record.rejectedAt?.toISOString() || record.expiresAt?.toISOString() || undefined,
    durationMinutes: Math.max(0, Math.round(durationSeconds / 60)),
    distanceKm: Number((distanceMeters / 1000).toFixed(2)),
    estimatedFareETB: decimalToNumber(record.estimatedFare),
    finalFareETB: finalFare,
    paymentMethod: mapPaymentMethod(record.payment?.paymentMethod),
    paymentStatus: mapPaymentStatus(record.payment?.paymentStatus),
    status: mapRideStatus(record.bookingStatus),
    statusLabel: record.bookingStatus.replaceAll('_', ' '),
    acceptedAt: record.acceptedAt?.toISOString() || null,
    rejectedAt: record.rejectedAt?.toISOString() || null,
    rejectedReason: record.rejectionReason,
    cancelledAt: record.cancelledAt?.toISOString() || null,
    cancellationReason: record.cancellationReason,
    cancelledBy: record.cancelledBy,
    expiresAt: record.expiresAt?.toISOString() || null,
    payment: record.payment
      ? {
          amount: decimalToNumber(record.payment.amount),
          currency: record.payment.currency,
          paymentMethod: record.payment.paymentMethod,
          paymentStatus: record.payment.paymentStatus,
          transactionReference: record.payment.transactionReference,
          gatewayReference: record.payment.gatewayReference,
          paidAt: record.payment.paidAt?.toISOString() || null,
        }
      : null,
    isDemonstrationData: false,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

export class AdminRideHistoryService {
  async list(query: AdminRideHistoryQuery, context: { actorId?: string; ipAddress?: string; userAgent?: string }) {
    const where = buildWhere(query);
    const orderBy: Prisma.BookingOrderByWithRelationInput[] = [
      { [query.sortBy]: query.sortOrder },
      { id: 'asc' },
    ];

    const [total, records] = await prisma.$transaction([
      prisma.booking.count({ where }),
      prisma.booking.findMany({
        where,
        select: rideSelect,
        orderBy,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);

    if (context.actorId) {
      void auditService.record({
        actorId: context.actorId,
        actorType: ActorType.ADMIN,
        action: 'ADMIN_RIDE_HISTORY_VIEWED',
        entityType: 'Booking',
        entityId: 'ride-history',
        ipAddress: context.ipAddress,
        userAgent: context.userAgent,
        metadata: {
          page: query.page,
          limit: query.limit,
          status: query.status || 'ALL',
          filters: {
            search: Boolean(query.search),
            passengerId: query.passengerId,
            driverId: query.driverId,
            subcityId: query.subcityId,
            paymentMethod: query.paymentMethod,
            paymentStatus: query.paymentStatus,
          },
        },
      });
    }

    return {
      rides: records.map(mapRideRecord),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit) || 1,
      },
    };
  }

  async getDetail(rideId: string, context: { actorId?: string; ipAddress?: string; userAgent?: string }) {
    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    const record = await prisma.booking.findFirst({
      where: {
        OR: uuidPattern.test(rideId)
          ? [{ id: rideId }, { bookingReference: rideId }]
          : [{ bookingReference: rideId }],
      },
      select: rideSelect,
    });
    if (!record) return null;

    if (context.actorId) {
      void auditService.record({
        actorId: context.actorId,
        actorType: ActorType.ADMIN,
        action: 'ADMIN_RIDE_HISTORY_DETAIL_VIEWED',
        entityType: 'Booking',
        entityId: record.id,
        ipAddress: context.ipAddress,
        userAgent: context.userAgent,
      });
    }

    return mapRideRecord(record);
  }

  async getSummary(query: AdminRideHistoryQuery) {
    const where = buildWhere(query);
    const [total, statuses, paid] = await prisma.$transaction([
      prisma.booking.count({ where }),
      prisma.booking.groupBy({
        by: ['bookingStatus'],
        where,
        _count: { _all: true },
        orderBy: { bookingStatus: 'asc' },
      }),
      prisma.payment.aggregate({
        where: {
          paymentStatus: PaymentStatus.SUCCESS,
          booking: { is: where },
        },
        _sum: { amount: true },
      }),
    ]);

    const statusCounts = Object.fromEntries(
      statuses.map((item) => [
        item.bookingStatus,
        typeof item._count === 'object' && item._count ? item._count._all || 0 : 0,
      ])
    );
    return {
      total,
      completed: statusCounts.TRIP_COMPLETED || 0,
      cancelled: statusCounts.CANCELLED || 0,
      rejected: statusCounts.REJECTED || 0,
      expired: statusCounts.EXPIRED || 0,
      collectedAmount: decimalToNumber(paid._sum.amount),
    };
  }
}

export const adminRideHistoryService = new AdminRideHistoryService();
