import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockRequest } = vi.hoisted(() => ({
  mockRequest: vi.fn(),
}));

vi.mock('react-native', () => ({
  Platform: { OS: 'android' },
}));

vi.mock('../services/apiClient', () => ({
  driverApiRequest: mockRequest,
  registerSessionExpiredHandler: vi.fn(),
}));

vi.mock('../services/driverAuthService', () => ({
  logoutDriver: vi.fn().mockResolvedValue(undefined),
  restoreDriverSession: vi.fn().mockResolvedValue(null),
}));

vi.mock('../utils/secureStorage', () => ({
  DriverTokenStorage: {
    clearTokens: vi.fn().mockResolvedValue(undefined),
    getAccessToken: vi.fn().mockResolvedValue(null),
    getRefreshToken: vi.fn().mockResolvedValue(null),
    saveTokens: vi.fn().mockResolvedValue(undefined),
  },
  DriverPreferenceStorage: {
    getRememberedEmail: vi.fn().mockResolvedValue(''),
    setRememberedEmail: vi.fn().mockResolvedValue(undefined),
    getActiveBgRideId: vi.fn().mockResolvedValue(null),
    setActiveBgRideId: vi.fn().mockResolvedValue(undefined),
  },
}));

vi.mock('../services/driverRideService', () => ({
  driverRideService: {},
}));

vi.mock('../services/backgroundLocationTask', () => ({
  startBackgroundTripTracking: vi.fn().mockResolvedValue(true),
  stopBackgroundTripTracking: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../services/driverSocketService', () => ({
  driverSocketClient: {
    connect: vi.fn(),
    disconnect: vi.fn(),
    joinRideRoom: vi.fn(),
  },
}));

import { driverEarningsService } from '../services/driverEarningsService';
import { useDriverStore } from '../store/useDriverStore';

describe('Driver Mobile Earnings Integration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('requests backend overview, paginated period history, and transaction detail', async () => {
    mockRequest.mockResolvedValueOnce({
      currency: 'ETB',
      totalEarnings: 980,
      availableBalance: 980,
      pendingEarnings: 120,
      todayEarnings: 240,
      weekEarnings: 500,
      monthEarnings: 980,
      completedTrips: 5,
      todayTrips: 1,
      weekTrips: 3,
      monthTrips: 5,
      pendingTrips: 1,
    });

    const overview = await driverEarningsService.getOverview();
    expect(mockRequest).toHaveBeenCalledWith('/driver/earnings/overview');
    expect(overview.availableBalance).toBe(980);

    mockRequest.mockResolvedValueOnce({
      items: [],
      periodTotal: 240,
      pagination: { page: 2, limit: 15, total: 20, totalPages: 2 },
    });

    const history = await driverEarningsService.getHistory({ period: 'week', page: 2, limit: 15 });
    expect(mockRequest).toHaveBeenCalledWith('/driver/earnings/history?page=2&limit=15&period=week');
    expect(history.pagination.totalPages).toBe(2);

    mockRequest.mockResolvedValueOnce({ id: 'tx-1', netAmount: 240 });
    const detail = await driverEarningsService.getTransactionDetail('tx-1');
    expect(mockRequest).toHaveBeenCalledWith('/driver/earnings/tx-1');
    expect(detail.netAmount).toBe(240);
  });

  it('increments earningsInvalidationVersion when invalidated after trip completion or socket event', () => {
    const before = useDriverStore.getState().earningsInvalidationVersion;
    useDriverStore.getState().invalidateEarnings();
    expect(useDriverStore.getState().earningsInvalidationVersion).toBe(before + 1);
  });
});
