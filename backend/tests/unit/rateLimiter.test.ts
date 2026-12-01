import { describe, expect, it } from 'vitest';
import jwt from 'jsonwebtoken';
import { env } from '../../src/config/env';
import { buildRateLimitKey, resolveVerifiedRateUser } from '../../src/core/middleware/rateLimiter';

describe('Backend Rate Limiter Key & Policy Strategy', () => {
  it('keys authenticated requests by verified role and userId instead of shared IP', () => {
    const tokenA = jwt.sign({ sub: 'passenger-1', role: 'PASSENGER' }, env.JWT_ACCESS_SECRET, {
      expiresIn: '5m',
    });
    const tokenB = jwt.sign({ sub: 'driver-2', role: 'DRIVER' }, env.JWT_ACCESS_SECRET, {
      expiresIn: '5m',
    });

    const reqA: any = {
      ip: '102.213.10.1',
      headers: { authorization: `Bearer ${tokenA}` },
    };
    const reqB: any = {
      ip: '102.213.10.1',
      headers: { authorization: `Bearer ${tokenB}` },
    };

    expect(buildRateLimitKey(reqA, 'api')).toBe('api:user:PASSENGER:passenger-1');
    expect(buildRateLimitKey(reqB, 'api')).toBe('api:user:DRIVER:driver-2');
    expect(buildRateLimitKey(reqA, 'api')).not.toBe(buildRateLimitKey(reqB, 'api'));
  });

  it('ignores unverified headers/query params and falls back to IP for anonymous or invalid tokens', () => {
    const reqSpoofed: any = {
      ip: '102.213.10.99',
      headers: {
        'x-user-id': 'spoofed-admin',
        authorization: 'Bearer invalid.jwt.token',
      },
      query: { userId: 'spoofed-query' },
    };

    expect(resolveVerifiedRateUser(reqSpoofed)).toBeNull();
    expect(buildRateLimitKey(reqSpoofed, 'api')).toBe('api:ip:102.213.10.99');
  });
});
