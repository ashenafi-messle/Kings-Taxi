import { env } from '../../config/env';
import { AppError } from '../../core/errors/appError';
import { logger } from '../../core/logging/logger';

export interface RouteCoordinate {
  latitude: number;
  longitude: number;
}

export interface DrivingRouteResult {
  provider: 'openrouteservice';
  coordinates: RouteCoordinate[];
  plannedDistanceMeters: number;
  estimatedDurationSeconds: number;
  cached: boolean;
}

interface CacheEntry {
  value: Omit<DrivingRouteResult, 'cached'>;
  expiresAt: number;
}

const ROUTE_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const ROUTE_CACHE_MAX_ENTRIES = 500;
const ORS_TIMEOUT_MS = 8000;

export function isValidRouteCoordinate(lat: unknown, lon: unknown): lat is number {
  return (
    typeof lat === 'number' &&
    typeof lon === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= -90 &&
    lat <= 90 &&
    lon >= -180 &&
    lon <= 180 &&
    !(lat === 0 && lon === 0)
  );
}

function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export class OrsRoutingService {
  private cache = new Map<string, CacheEntry>();
  private inflight = new Map<string, Promise<Omit<DrivingRouteResult, 'cached'>>>();

  clearCache(): void {
    this.cache.clear();
    this.inflight.clear();
  }

  private buildCacheKey(startLat: number, startLon: number, endLat: number, endLon: number): string {
    // Round to 4 decimals (~11m) to maximize safe cache reuse across driver & passenger
    return `${startLat.toFixed(4)},${startLon.toFixed(4)}->${endLat.toFixed(4)},${endLon.toFixed(4)}`;
  }

  private getCached(key: string): Omit<DrivingRouteResult, 'cached'> | null {
    const entry = this.cache.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.cache.delete(key);
      return null;
    }
    return entry.value;
  }

  private setCached(key: string, value: Omit<DrivingRouteResult, 'cached'>): void {
    if (this.cache.size >= ROUTE_CACHE_MAX_ENTRIES) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey) this.cache.delete(oldestKey);
    }
    this.cache.set(key, {
      value,
      expiresAt: Date.now() + ROUTE_CACHE_TTL_MS,
    });
  }

  async getDrivingRoute(params: {
    startLatitude: number;
    startLongitude: number;
    endLatitude: number;
    endLongitude: number;
  }): Promise<DrivingRouteResult> {
    const { startLatitude, startLongitude, endLatitude, endLongitude } = params;

    if (
      !isValidRouteCoordinate(startLatitude, startLongitude) ||
      !isValidRouteCoordinate(endLatitude, endLongitude)
    ) {
      throw new AppError(
        'Valid origin and destination GPS coordinates are required for road routing.',
        400,
        'INVALID_COORDINATES'
      );
    }

    // Avoid external API call if origin and destination are practically identical (< 15m)
    if (haversineMeters(startLatitude, startLongitude, endLatitude, endLongitude) < 15) {
      return {
        provider: 'openrouteservice',
        coordinates: [
          { latitude: startLatitude, longitude: startLongitude },
          { latitude: endLatitude, longitude: endLongitude },
        ],
        plannedDistanceMeters: 0,
        estimatedDurationSeconds: 0,
        cached: true,
      };
    }

    const apiKey = (env.ORS_API_KEY || '').trim();
    if (!apiKey) {
      throw new AppError(
        'Road routing service is not configured on the server.',
        503,
        'ROUTING_NOT_CONFIGURED'
      );
    }

    const cacheKey = this.buildCacheKey(startLatitude, startLongitude, endLatitude, endLongitude);
    const cached = this.getCached(cacheKey);
    if (cached) {
      return { ...cached, cached: true };
    }

    const existingInflight = this.inflight.get(cacheKey);
    if (existingInflight) {
      const result = await existingInflight;
      return { ...result, cached: true };
    }

    const fetchPromise = this.fetchFromOrs(
      apiKey,
      startLatitude,
      startLongitude,
      endLatitude,
      endLongitude
    );
    this.inflight.set(cacheKey, fetchPromise);

    try {
      const result = await fetchPromise;
      this.setCached(cacheKey, result);
      return { ...result, cached: false };
    } finally {
      this.inflight.delete(cacheKey);
    }
  }

  private async fetchFromOrs(
    apiKey: string,
    startLat: number,
    startLon: number,
    endLat: number,
    endLon: number
  ): Promise<Omit<DrivingRouteResult, 'cached'>> {
    const baseUrl = (env.ORS_BASE_URL || 'https://api.heigit.org/openrouteservice/v2').replace(
      /\/+$/,
      ''
    );
    const endpoint = `${baseUrl}/directions/driving-car/geojson`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), ORS_TIMEOUT_MS);

    let response: Response;
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: apiKey,
          'Content-Type': 'application/json',
          Accept: 'application/json, application/geo+json',
        },
        body: JSON.stringify({
          coordinates: [
            [startLon, startLat],
            [endLon, endLat],
          ],
        }),
        signal: controller.signal,
      });
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        logger.warn({ endpoint }, '[OrsRoutingService] Provider request timed out');
        throw new AppError('Road routing request timed out.', 504, 'ROUTING_TIMEOUT');
      }
      logger.warn({ err: err?.message }, '[OrsRoutingService] Network failure calling ORS');
      throw new AppError('Unable to reach road routing provider.', 502, 'ROUTING_PROVIDER_ERROR');
    } finally {
      clearTimeout(timeout);
    }

    if (!response.ok) {
      logger.warn({ status: response.status }, '[OrsRoutingService] ORS returned non-OK HTTP status');
      if (response.status === 401 || response.status === 403) {
        throw new AppError(
          'Road routing provider authentication failed.',
          503,
          'ROUTING_AUTH_ERROR'
        );
      }
      if (response.status === 429) {
        throw new AppError(
          'Road routing quota limit reached. Please retry shortly.',
          429,
          'ROUTING_RATE_LIMITED'
        );
      }
      if (response.status === 400 || response.status === 404) {
        throw new AppError(
          'No drivable road route found between the selected locations.',
          422,
          'ROUTE_NOT_FOUND'
        );
      }
      throw new AppError(
        'Road routing service is temporarily unavailable.',
        502,
        'ROUTING_PROVIDER_ERROR'
      );
    }

    let payload: any;
    try {
      payload = await response.json();
    } catch {
      throw new AppError(
        'Invalid response received from road routing provider.',
        502,
        'ROUTING_INVALID_RESPONSE'
      );
    }

    const feature = payload?.features?.[0];
    const rawCoords = feature?.geometry?.coordinates;
    const summary = feature?.properties?.summary;

    if (!Array.isArray(rawCoords) || rawCoords.length < 2 || !summary) {
      throw new AppError(
        'Road routing response did not contain a valid route geometry.',
        502,
        'ROUTING_INVALID_RESPONSE'
      );
    }

    const coordinates: RouteCoordinate[] = [];
    for (const pair of rawCoords) {
      if (Array.isArray(pair) && pair.length >= 2) {
        const lon = Number(pair[0]);
        const lat = Number(pair[1]);
        if (isValidRouteCoordinate(lat, lon)) {
          coordinates.push({ latitude: lat, longitude: lon });
        }
      }
    }

    if (coordinates.length < 2) {
      throw new AppError(
        'Road routing geometry contained insufficient valid coordinates.',
        502,
        'ROUTING_INVALID_RESPONSE'
      );
    }

    const plannedDistanceMeters = Math.max(0, Math.round(Number(summary.distance) || 0));
    const estimatedDurationSeconds = Math.max(0, Math.round(Number(summary.duration) || 0));

    return {
      provider: 'openrouteservice',
      coordinates,
      plannedDistanceMeters,
      estimatedDurationSeconds,
    };
  }
}

export const orsRoutingService = new OrsRoutingService();
