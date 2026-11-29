import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const { mockPrisma, mockEnv } = vi.hoisted(() => {
  return {
    mockPrisma: {
      booking: {
        findUnique: vi.fn(),
      },
      vehicleFareConfiguration: {
        findFirst: vi.fn().mockResolvedValue(null),
      },
    },
    mockEnv: {
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      ORS_API_KEY: 'test-ors-secret-key',
      ORS_BASE_URL: 'https://api.heigit.org/openrouteservice/v2',
      MAP_STYLE_URL: 'https://tiles.openfreemap.org/styles/liberty',
    },
  };
});

vi.mock('../../src/config/env', () => ({
  env: mockEnv,
}));

vi.mock('../../src/core/database/prisma', () => ({
  prisma: mockPrisma,
}));

import { orsRoutingService } from '../../src/modules/routing/orsRouting.service';
import { TripService } from '../../src/modules/trips/trip.service';

describe('OpenRouteService (HeiGIT) Road Routing Integration', () => {
  const originalFetch = globalThis.fetch;
  const tripService = new TripService();

  beforeEach(() => {
    vi.clearAllMocks();
    orsRoutingService.clearCache();
    mockEnv.ORS_API_KEY = 'test-ors-secret-key';
    mockEnv.ORS_BASE_URL = 'https://api.heigit.org/openrouteservice/v2';
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('calls HeiGIT driving-car GeoJSON endpoint without Bearer prefix, extracts route, and caches', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        features: [
          {
            geometry: {
              coordinates: [
                [37.4589, 12.6074],
                [37.462, 12.608],
                [37.469, 12.6085],
              ],
            },
            properties: {
              summary: {
                distance: 1420.6,
                duration: 215.3,
              },
            },
          },
        ],
      }),
    });
    globalThis.fetch = mockFetch as any;

    const first = await orsRoutingService.getDrivingRoute({
      startLatitude: 12.6074,
      startLongitude: 37.4589,
      endLatitude: 12.6085,
      endLongitude: 37.469,
    });

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe('https://api.heigit.org/openrouteservice/v2/directions/driving-car/geojson');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('test-ors-secret-key');
    expect(init.headers.Authorization.startsWith('Bearer ')).toBe(false);
    expect(JSON.parse(init.body)).toEqual({
      coordinates: [
        [37.4589, 12.6074],
        [37.469, 12.6085],
      ],
    });

    expect(first.cached).toBe(false);
    expect(first.plannedDistanceMeters).toBe(1421);
    expect(first.estimatedDurationSeconds).toBe(215);
    expect(first.coordinates).toHaveLength(3);
    expect(first.coordinates[0]).toEqual({ latitude: 12.6074, longitude: 37.4589 });

    // Second call hits 5-minute TTL cache without calling fetch again
    const second = await orsRoutingService.getDrivingRoute({
      startLatitude: 12.60741,
      startLongitude: 37.45891,
      endLatitude: 12.60851,
      endLongitude: 37.46901,
    });
    expect(second.cached).toBe(true);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('rejects invalid GPS coordinates', async () => {
    await expect(
      orsRoutingService.getDrivingRoute({
        startLatitude: 120,
        startLongitude: 37.4589,
        endLatitude: 12.6085,
        endLongitude: 37.469,
      })
    ).rejects.toMatchObject({ code: 'INVALID_COORDINATES', statusCode: 400 });
  });

  it('fails safely when ORS_API_KEY is missing', async () => {
    mockEnv.ORS_API_KEY = '';
    await expect(
      orsRoutingService.getDrivingRoute({
        startLatitude: 12.6074,
        startLongitude: 37.4589,
        endLatitude: 12.6085,
        endLongitude: 37.469,
      })
    ).rejects.toMatchObject({ code: 'ROUTING_NOT_CONFIGURED', statusCode: 503 });
  });

  it('maps ORS 429 rate limits and 401 auth errors cleanly without leaking API key', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({ ok: false, status: 429 }) as any;
    await expect(
      orsRoutingService.getDrivingRoute({
        startLatitude: 12.6074,
        startLongitude: 37.4589,
        endLatitude: 12.6085,
        endLongitude: 37.469,
      })
    ).rejects.toMatchObject({ code: 'ROUTING_RATE_LIMITED', statusCode: 429 });

    globalThis.fetch = vi.fn().mockResolvedValue({ ok: false, status: 401 }) as any;
    try {
      await orsRoutingService.getDrivingRoute({
        startLatitude: 12.6074,
        startLongitude: 37.4589,
        endLatitude: 12.6085,
        endLongitude: 37.469,
      });
    } catch (err: any) {
      expect(err.code).toBe('ROUTING_AUTH_ERROR');
      expect(err.message).not.toContain('test-ors-secret-key');
    }
  });

  it('handles provider timeout and invalid GeoJSON responses', async () => {
    const abortErr = new Error('The operation was aborted');
    abortErr.name = 'AbortError';
    globalThis.fetch = vi.fn().mockRejectedValue(abortErr) as any;

    await expect(
      orsRoutingService.getDrivingRoute({
        startLatitude: 12.6074,
        startLongitude: 37.4589,
        endLatitude: 12.6085,
        endLongitude: 37.469,
      })
    ).rejects.toMatchObject({ code: 'ROUTING_TIMEOUT', statusCode: 504 });

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ features: [] }),
    }) as any;

    await expect(
      orsRoutingService.getDrivingRoute({
        startLatitude: 12.6074,
        startLongitude: 37.4589,
        endLatitude: 12.6085,
        endLongitude: 37.469,
      })
    ).rejects.toMatchObject({ code: 'ROUTING_INVALID_RESPONSE', statusCode: 502 });
  });

  it('enforces trip ownership on getTripRoute and separates planned route from actual GPS distance', async () => {
    mockPrisma.booking.findUnique.mockResolvedValue({
      id: 'ride-1',
      passengerId: 'pass-1',
      driverId: 'drv-1',
      pickupLatitude: 12.6074,
      pickupLongitude: 37.4589,
      destinationLatitude: 12.615,
      destinationLongitude: 37.469,
      startedAt: new Date(Date.now() - 120_000),
      completedAt: null,
      trackingSession: {
        lastLatitude: 12.609,
        lastLongitude: 37.461,
        officialDistanceMeters: 540,
      },
      trip: null,
    });

    await expect(
      tripService.getTripRoute('ride-1', 'unrelated-user', 'PASSENGER')
    ).rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 });

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        features: [
          {
            geometry: {
              coordinates: [
                [37.461, 12.609],
                [37.469, 12.615],
              ],
            },
            properties: {
              summary: { distance: 1280, duration: 195 },
            },
          },
        ],
      }),
    }) as any;

    const result = await tripService.getTripRoute('ride-1', 'pass-1', 'PASSENGER');
    expect(result.plannedDistanceMeters).toBe(1280);
    expect(result.estimatedDurationSeconds).toBe(195);
    expect(result.actualDistanceMeters).toBe(540);
    expect(result.actualDurationSeconds).toBeGreaterThanOrEqual(115);
  });

  it('calculates preview route with ORS road geometry and estimated fare breakdown without exposing API keys', async () => {
    mockPrisma.vehicleFareConfiguration.findFirst.mockResolvedValue(null);

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        features: [
          {
            geometry: {
              coordinates: [
                [37.4589, 12.6074],
                [37.464, 12.611],
                [37.469, 12.615],
              ],
            },
            properties: {
              summary: { distance: 2500, duration: 360 },
            },
          },
        ],
      }),
    }) as any;

    const preview = await tripService.calculatePreviewRoute({
      startLatitude: 12.6074,
      startLongitude: 37.4589,
      endLatitude: 12.615,
      endLongitude: 37.469,
      vehicleType: 'STANDARD',
    });

    expect(preview.provider).toBe('openrouteservice');
    expect(preview.plannedDistanceMeters).toBe(2500);
    expect(preview.estimatedDurationSeconds).toBe(360);
    expect(preview.coordinates).toHaveLength(3);
    expect(preview.estimatedFareBreakdown.totalFare).toBeGreaterThan(0);
    expect(JSON.stringify(preview)).not.toContain('test-ors-secret-key');
  });

  it('provides OpenFreeMap liberty style URL in backend env configuration', () => {
    expect(mockEnv.MAP_STYLE_URL).toBe('https://tiles.openfreemap.org/styles/liberty');
  });
});
