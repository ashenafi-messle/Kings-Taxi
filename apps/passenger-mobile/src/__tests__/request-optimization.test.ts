import fs from 'fs';
import path from 'path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({
  Platform: { OS: 'web' },
  AppState: {
    currentState: 'active',
    addEventListener: vi.fn(() => ({ remove: vi.fn() })),
  },
}));

const { mockAuthState } = vi.hoisted(() => ({
  mockAuthState: {
    token: null as string | null,
    isAuthenticated: false,
  },
}));

vi.mock('../stores/auth.store', () => ({
  useAuthStore: {
    getState: () => mockAuthState,
    setState: (partial: any) => Object.assign(mockAuthState, partial),
  },
}));

import { apiFetch, clearApiClientCaches, registerAuthHandlers } from '../config/apiClient';
import { networkService } from '../services/network.service';
import { RideService, clearPreviewRouteCache } from '../services/ride.service';
import { useAuthStore } from '../stores/auth.store';

describe('Passenger Mobile Request Optimization & Vehicle UI Removal', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    clearApiClientCaches();
    clearPreviewRouteCache();
  });

  it('deduplicates concurrent GET requests and honors 429 Retry-After cooldown', async () => {
    let fetchCount = 0;
    const mockFetch = vi.fn(async () => {
      fetchCount += 1;
      return {
        ok: false,
        status: 429,
        headers: { get: (k: string) => (k.toLowerCase() === 'retry-after' ? '30' : null) },
        json: async () => ({ message: 'Too many requests' }),
      } as any;
    });
    vi.stubGlobal('fetch', mockFetch);

    // Concurrent GETs share 1 network call
    const [r1, r2] = await Promise.all([
      apiFetch('/passengers/drivers?subcityId=sub-1'),
      apiFetch('/passengers/drivers?subcityId=sub-1'),
    ]);

    expect(fetchCount).toBe(1);
    expect(r1.success).toBe(false);
    expect(r2.success).toBe(false);

    // Subsequent call during Retry-After cooldown is short-circuited without hitting backend
    const r3 = await apiFetch('/passengers/drivers?subcityId=sub-1');
    expect(fetchCount).toBe(1);
    expect(r3.success).toBe(false);
  });

  it('NetworkService deduplicates concurrent probes and treats 429 as reachable with cooldown', async () => {
    let probeCalls = 0;
    const mockFetch = vi.fn(async () => {
      probeCalls += 1;
      return {
        ok: false,
        status: 429,
        headers: { get: (k: string) => (k.toLowerCase() === 'retry-after' ? '45' : null) },
      } as any;
    });
    vi.stubGlobal('fetch', mockFetch);

    const [ok1, ok2] = await Promise.all([
      networkService.checkReachability(),
      networkService.checkReachability(),
    ]);

    expect(probeCalls).toBe(1);
    expect(ok1).toBe(true);
    expect(ok2).toBe(true);

    // Next check within cooldown does not fire another HTTP request
    const ok3 = await networkService.checkReachability();
    expect(probeCalls).toBe(1);
    expect(ok3).toBe(true);
  });

  it('skips calculatePreviewRoute when unauthenticated and caches identical authenticated routes', async () => {
    useAuthStore.setState({ token: null, isAuthenticated: false } as any);
    const mockFetch = vi.fn();
    vi.stubGlobal('fetch', mockFetch);

    const unauthRes = await RideService.calculatePreviewRoute({
      startLatitude: 12.6074,
      startLongitude: 37.4589,
      endLatitude: 12.608,
      endLongitude: 37.469,
    });
    expect(unauthRes.success).toBe(false);
    expect(mockFetch).not.toHaveBeenCalled();

    useAuthStore.setState({ token: 'valid-token', isAuthenticated: true } as any);
    registerAuthHandlers(
      () => 'valid-token',
      async () => false
    );

    const authFetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: { get: () => null },
      json: async () => ({
        success: true,
        data: {
          coordinates: [{ latitude: 12.6074, longitude: 37.4589 }],
          plannedDistanceMeters: 1500,
          estimatedDurationSeconds: 240,
        },
      }),
    }));
    vi.stubGlobal('fetch', authFetch);

    const res1 = await RideService.calculatePreviewRoute({
      startLatitude: 12.6074,
      startLongitude: 37.4589,
      endLatitude: 12.608,
      endLongitude: 37.469,
    });
    const res2 = await RideService.calculatePreviewRoute({
      startLatitude: 12.6074,
      startLongitude: 37.4589,
      endLatitude: 12.608,
      endLongitude: 37.469,
    });

    expect(res1.success).toBe(true);
    expect(res2.success).toBe(true);
    expect(authFetch).toHaveBeenCalledTimes(1);
  });

  it('removes post-acceptance vehicle category selection UI from active.tsx', () => {
    const activeTsx = fs.readFileSync(
      path.resolve(__dirname, '../../app/rides/active.tsx'),
      'utf8'
    );
    expect(activeTsx).not.toContain('Select Your Vehicle for this Trip');
    expect(activeTsx).not.toContain('Confirm Vehicle Selection');
    expect(activeTsx).not.toContain('selectVehicleForApprovedRide');
    expect(activeTsx).toContain("status === 'DRIVER_APPROVED'");
  });
});
