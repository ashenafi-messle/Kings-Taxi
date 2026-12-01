import { Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import jwt from 'jsonwebtoken';
import { env } from '../../config/env';
import { ApiResponse } from '../response/apiResponse';

interface VerifiedRateUser {
  sub: string;
  role: string;
}

/**
 * Extracts verified user identity from req.user or a cryptographically verified Bearer JWT.
 * Never trusts unvalidated headers or query parameters.
 */
export function resolveVerifiedRateUser(req: Request): VerifiedRateUser | null {
  if (req.user?.sub && req.user?.role) {
    return { sub: req.user.sub, role: req.user.role };
  }

  const authHeader = req.headers['authorization'];
  if (!authHeader || !/^Bearer\s+/i.test(authHeader)) {
    return null;
  }

  const token = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (!token) return null;

  try {
    const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET) as { sub?: string; role?: string };
    if (decoded?.sub && decoded?.role) {
      return { sub: decoded.sub, role: decoded.role };
    }
  } catch {
    // Expired or invalid token falls back to IP-based rate limiting
  }
  return null;
}

export function buildRateLimitKey(req: Request, bucket: string): string {
  const user = resolveVerifiedRateUser(req);
  if (user) {
    return `${bucket}:user:${user.role}:${user.sub}`;
  }
  return `${bucket}:ip:${req.ip || 'unknown'}`;
}

function createRateLimitHandler(windowMs: number, message: string) {
  return (_req: Request, res: Response) => {
    const retryAfterSeconds = Math.max(1, Math.ceil(windowMs / 1000));
    res.setHeader('Retry-After', String(retryAfterSeconds));
    ApiResponse.error(res, 'TOO_MANY_REQUESTS', message, 429, {
      retryAfterMs: windowMs,
      retryAfterSeconds,
    });
  };
}

/**
 * Dedicated lightweight limiter for health/liveness/readiness probes.
 * Isolated from general API traffic so probes never exhaust user API quotas.
 */
export const healthRateLimiter = rateLimit({
  windowMs: 60_000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `health:ip:${req.ip || 'unknown'}`,
  handler: createRateLimitHandler(60_000, 'Too many health check requests. Please slow down.'),
});

/**
 * High-frequency GPS telematics limiter keyed by authenticated driver/user ID.
 */
export const gpsRateLimiter = rateLimit({
  windowMs: 60_000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => buildRateLimitKey(req, 'gps'),
  handler: createRateLimitHandler(60_000, 'Too many GPS location updates. Please slow down.'),
});

/**
 * Route-calculation limiter protecting external OpenRouteService quota.
 */
export const routeRateLimiter = rateLimit({
  windowMs: 5 * 60_000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => buildRateLimitKey(req, 'route'),
  handler: createRateLimitHandler(5 * 60_000, 'Too many route calculation requests. Please try again shortly.'),
});

/**
 * General API rate limiter.
 * - Keyed by verified (role, userId) when authenticated so shared Wi-Fi/NAT users do not starve each other.
 * - Falls back to IP for anonymous/unauthenticated requests.
 * - Skips endpoints that have dedicated policy limiters (health, auth, GPS, route).
 */
export const globalRateLimiter = rateLimit({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: (req) => {
    const baseMax = env.RATE_LIMIT_MAX;
    return resolveVerifiedRateUser(req) ? Math.max(baseMax, 300) : Math.max(baseMax, 120);
  },
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => buildRateLimitKey(req, 'api'),
  skip: (req) => {
    const path = req.path || '';
    return (
      path.startsWith('/api/v1/health') ||
      path === '/api/v1/live' ||
      path === '/api/v1/ready' ||
      path.startsWith('/api/v1/auth/') ||
      /^\/api\/v1\/trips\/[^/]+\/location$/.test(path) ||
      path === '/api/v1/trips/route/calculate' ||
      /^\/api\/v1\/trips\/[^/]+\/route$/.test(path)
    );
  },
  handler: createRateLimitHandler(
    env.RATE_LIMIT_WINDOW_MS,
    'Too many requests. Please try again shortly.'
  ),
});
