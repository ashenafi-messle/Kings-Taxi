import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockClearTokens, mockGetRememberedEmail } = vi.hoisted(() => ({
  mockClearTokens: vi.fn().mockResolvedValue(undefined),
  mockGetRememberedEmail: vi.fn().mockResolvedValue('driver@kingstaxi.et'),
}));

vi.mock('react-native', () => ({
  Platform: { OS: 'android' },
}));

vi.mock('../utils/secureStorage', () => ({
  DriverTokenStorage: {
    clearTokens: mockClearTokens,
    getAccessToken: vi.fn().mockResolvedValue(null),
    getRefreshToken: vi.fn().mockResolvedValue(null),
    saveTokens: vi.fn().mockResolvedValue(undefined),
  },
  DriverPreferenceStorage: {
    getRememberedEmail: mockGetRememberedEmail,
    setRememberedEmail: vi.fn().mockResolvedValue(undefined),
    getActiveBgRideId: vi.fn().mockResolvedValue(null),
    setActiveBgRideId: vi.fn().mockResolvedValue(undefined),
  },
}));

vi.mock('../services/backgroundLocationTask', () => ({
  startBackgroundTripTracking: vi.fn().mockResolvedValue(true),
  stopBackgroundTripTracking: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../services/driverAuthService', () => ({
  logoutDriver: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../services/driverRideService', () => ({
  driverRideService: {},
}));

vi.mock('../services/driverSocketService', () => ({
  driverSocketClient: {
    connect: vi.fn(),
    disconnect: vi.fn(),
    joinRideRoom: vi.fn(),
  },
}));

vi.mock('../services/apiClient', () => ({
  driverApiRequest: vi.fn(),
  registerSessionExpiredHandler: vi.fn(),
}));

import { useDriverStore } from '../store/useDriverStore';

describe('Driver Cold-Start Authentication & Remember Email', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('requires fresh login on cold process start and pre-populates remembered email only', async () => {
    await useDriverStore.getState().restoreSession();

    const state = useDriverStore.getState();
    expect(state.isRestoringSession).toBe(false);
    expect(state.auth.isAuthenticated).toBe(false);
    expect(state.auth.driverId).toBeNull();
    expect(state.rememberedIdentifier).toBe('driver@kingstaxi.et');
    expect(state.isRemembered).toBe(true);
    expect(mockClearTokens).toHaveBeenCalledTimes(1);
  });
});
