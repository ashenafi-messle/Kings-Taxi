import { DRIVER_API_ENDPOINTS } from '../config/api';
import { driverApiRequest } from './apiClient';

export type EarningsPeriodFilter = 'today' | 'week' | 'month' | 'custom' | 'all';

export type DriverEarningTransactionType =
  | 'TRIP_EARNING'
  | 'PLATFORM_COMMISSION'
  | 'ADJUSTMENT_CREDIT'
  | 'ADJUSTMENT_DEBIT'
  | 'REFUND_REVERSAL';

export type DriverEarningStatus = 'PENDING' | 'CONFIRMED' | 'REVERSED';

export interface DriverEarningsOverviewDto {
  currency: string;
  timezone: string;
  commissionRate: number;
  earningsDefinition: string;
  totalEarnings: number;
  grossEarnings: number;
  totalCommission: number;
  availableBalance: number;
  pendingEarnings: number;
  todayEarnings: number;
  weekEarnings: number;
  monthEarnings: number;
  completedTrips: number;
  todayTrips: number;
  weekTrips: number;
  monthTrips: number;
  pendingTrips: number;
  periodBoundaries: {
    todayStart: string;
    todayEnd: string;
    weekStart: string;
    weekEnd: string;
    monthStart: string;
    monthEnd: string;
  };
  updatedAt: string;
}

export interface DriverEarningHistoryItemDto {
  id: string;
  transactionType: DriverEarningTransactionType;
  status: DriverEarningStatus;
  currency: string;
  grossAmount: number;
  commissionAmount: number;
  netAmount: number;
  amount: number;
  tripReference: string | null;
  paymentMethod: string | null;
  description: string;
  bookingId: string | null;
  tripId: string | null;
  effectiveAt: string;
  createdAt: string;
}

export interface DriverEarningHistoryResponseDto {
  items: DriverEarningHistoryItemDto[];
  periodTotal: number;
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface DriverEarningDetailDto extends DriverEarningHistoryItemDto {
  tripSummary: {
    bookingId: string;
    bookingReference: string;
    pickupLocation: string;
    destinationLocation: string;
    completedAt: string | null;
    distanceMeters: number | null;
    durationSeconds: number | null;
  } | null;
}

export const driverEarningsService = {
  getOverview(): Promise<DriverEarningsOverviewDto> {
    return driverApiRequest<DriverEarningsOverviewDto>(DRIVER_API_ENDPOINTS.earningsOverview);
  },

  getHistory(params: {
    page?: number;
    limit?: number;
    period?: EarningsPeriodFilter;
    startDate?: string;
    endDate?: string;
    transactionType?: DriverEarningTransactionType;
    status?: DriverEarningStatus;
  } = {}): Promise<DriverEarningHistoryResponseDto> {
    const search = new URLSearchParams();
    if (params.page) search.set('page', String(params.page));
    if (params.limit) search.set('limit', String(params.limit));
    if (params.period) search.set('period', params.period);
    if (params.startDate) search.set('startDate', params.startDate);
    if (params.endDate) search.set('endDate', params.endDate);
    if (params.transactionType) search.set('transactionType', params.transactionType);
    if (params.status) search.set('status', params.status);

    const qs = search.toString();
    const path = qs ? `${DRIVER_API_ENDPOINTS.earningsHistory}?${qs}` : DRIVER_API_ENDPOINTS.earningsHistory;
    return driverApiRequest<DriverEarningHistoryResponseDto>(path);
  },

  getTransactionDetail(transactionId: string): Promise<DriverEarningDetailDto> {
    return driverApiRequest<DriverEarningDetailDto>(DRIVER_API_ENDPOINTS.earningsDetail(transactionId));
  },
};
