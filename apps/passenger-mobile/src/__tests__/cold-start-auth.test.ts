import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockAsyncStorage, mockSecureStorage } = vi.hoisted(() => {
  const asyncMap = new Map<string, string>([
    ['@kings_taxi_remembered_email', 'passenger@kingstaxi.et'],
    ['kings_taxi_session_user', JSON.stringify({ id: 'p-1', fullName: 'Selam' })],
  ]);
  const secureMap = new Map<string, string>([
    ['kings_taxi_session_jwt', 'stale-jwt-token'],
    ['kings_taxi_session_refresh_token', 'stale-refresh-token'],
  ]);
  return {
    mockAsyncStorage: {
      getItem: vi.fn(async (k: string) => asyncMap.get(k) ?? null),
      setItem: vi.fn(async (k: string, v: string) => { asyncMap.set(k, v); }),
      removeItem: vi.fn(async (k: string) => { asyncMap.delete(k); }),
    },
    mockSecureStorage: {
      getItem: vi.fn(async (k: string) => secureMap.get(k) ?? null),
      setItem: vi.fn(async (k: string, v: string) => { secureMap.set(k, v); }),
      removeItem: vi.fn(async (k: string) => { secureMap.delete(k); }),
    },
  };
});

vi.mock('react-native', () => ({
  Platform: { OS: 'android' },
  NativeModules: {},
}));

vi.mock('expo-modules-core', () => ({
  Platform: { OS: 'android' },
  EventEmitter: class {},
  NativeModulesProxy: {},
  requireNativeModule: vi.fn(() => ({})),
  requireOptionalNativeModule: vi.fn(() => null),
}));

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: mockAsyncStorage,
}));

vi.mock('../utils/secureStorage', () => ({
  SecureStorageUtil: mockSecureStorage,
}));

vi.mock('expo-constants', () => ({
  default: { expoConfig: { extra: {} } },
}));

import { useAuthStore } from '../stores/auth.store';

describe('Passenger Cold-Start Authentication & Remember Email', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('clears persisted tokens on cold process start while preserving remembered email only', async () => {
    await useAuthStore.getState().loadInitialAuth();

    const state = useAuthStore.getState();
    expect(state.isSessionReady).toBe(true);
    expect(state.isAuthenticated).toBe(false);
    expect(state.authStatus).toBe('UNAUTHENTICATED');
    expect(state.token).toBeNull();
    expect(state.refreshToken).toBeNull();
    expect(state.user).toBeNull();
    expect(state.rememberedEmail).toBe('passenger@kingstaxi.et');
    expect(state.isEmailRemembered).toBe(true);

    expect(mockSecureStorage.removeItem).toHaveBeenCalledWith('kings_taxi_session_jwt');
    expect(mockSecureStorage.removeItem).toHaveBeenCalledWith('kings_taxi_session_refresh_token');

    // Subsequent in-process call (e.g. background/resume) does NOT wipe active in-memory login
    useAuthStore.setState({ isAuthenticated: true, token: 'live-in-memory-jwt', authStatus: 'AUTHENTICATED' });
    await useAuthStore.getState().loadInitialAuth();
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
    expect(useAuthStore.getState().token).toBe('live-in-memory-jwt');
  });
});
