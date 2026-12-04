import fs from 'fs';
import path from 'path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { storageMap } = vi.hoisted(() => ({
  storageMap: new Map<string, string>(),
}));

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn(async (key: string) => storageMap.get(key) ?? null),
    setItem: vi.fn(async (key: string, val: string) => {
      storageMap.set(key, val);
    }),
    removeItem: vi.fn(async (key: string) => {
      storageMap.delete(key);
    }),
  },
}));

vi.mock('react-native', () => ({
  Platform: { OS: 'web' },
  AppState: {
    currentState: 'active',
    addEventListener: vi.fn(() => ({ remove: vi.fn() })),
  },
}));

vi.mock('../stores/auth.store', () => ({
  useAuthStore: {
    getState: () => ({ token: 'test-passenger-jwt', isAuthenticated: true }),
  },
}));

import {
  hasCompletedOnboarding,
  markOnboardingCompleted,
  resetOnboardingStatus,
} from '../utils/onboardingStorage';
import {
  isBookingCancellable,
  PassengerBookingsService,
} from '../services/passengerBookings.service';
import { clearApiClientCaches } from '../config/apiClient';
import { UnifiedBookingItem } from '../types';

function makeBooking(overrides: Partial<UnifiedBookingItem>): UnifiedBookingItem {
  return {
    id: 'bk-1',
    reference: 'KT-REF-1',
    type: 'RIDE',
    title: 'Test Booking',
    subtitle: 'Sub',
    createdAt: new Date().toISOString(),
    scheduledAt: new Date().toISOString(),
    status: 'REQUESTED',
    normalizedStatus: 'PENDING',
    paymentStatus: 'PENDING',
    currency: 'ETB',
    totalAmount: 250,
    summaryDetails: {},
    ...overrides,
  };
}

describe('First-Install Onboarding & Unified Booking Cancellation', () => {
  beforeEach(() => {
    storageMap.clear();
    clearApiClientCaches();
    vi.restoreAllMocks();
  });

  it('persists first-install onboarding completion independently of auth', async () => {
    expect(await hasCompletedOnboarding()).toBe(false);
    await markOnboardingCompleted();
    expect(await hasCompletedOnboarding()).toBe(true);
    await resetOnboardingStatus();
    expect(await hasCompletedOnboarding()).toBe(false);
  });

  it('gates startup on onboarding flag in app/index.tsx and provides 5-slide onboarding in app/onboarding.tsx', () => {
    const indexSrc = fs.readFileSync(path.resolve(__dirname, '../../app/index.tsx'), 'utf8');
    const onboardingSrc = fs.readFileSync(path.resolve(__dirname, '../../app/onboarding.tsx'), 'utf8');

    expect(indexSrc).toContain('hasCompletedOnboarding');
    expect(indexSrc).toContain("router.replace('/onboarding')");
    expect(onboardingSrc).toContain('markOnboardingCompleted');
    expect(onboardingSrc).toContain("router.replace('/(auth)/login')");
    expect(onboardingSrc).toContain('BackHandler.addEventListener');
    expect(onboardingSrc).toContain('Get Started');
    expect(onboardingSrc).toContain('Skip');
  });

  it('evaluates cancellation eligibility accurately for Ride, Hotel, and Heritage bookings', () => {
    expect(isBookingCancellable(makeBooking({ type: 'RIDE', status: 'REQUESTED', normalizedStatus: 'PENDING' }))).toBe(true);
    expect(isBookingCancellable(makeBooking({ type: 'RIDE', status: 'DRIVER_ASSIGNED', normalizedStatus: 'CONFIRMED' }))).toBe(true);
    expect(isBookingCancellable(makeBooking({ type: 'RIDE', status: 'TRIP_STARTED', normalizedStatus: 'IN_PROGRESS' }))).toBe(false);
    expect(isBookingCancellable(makeBooking({ type: 'RIDE', status: 'TRIP_COMPLETED', normalizedStatus: 'COMPLETED' }))).toBe(false);

    expect(isBookingCancellable(makeBooking({ type: 'HOTEL', status: 'CONFIRMED', normalizedStatus: 'CONFIRMED' }))).toBe(true);
    expect(isBookingCancellable(makeBooking({ type: 'HOTEL', status: 'CHECKED_IN', normalizedStatus: 'IN_PROGRESS' }))).toBe(false);
    expect(isBookingCancellable(makeBooking({ type: 'HOTEL', status: 'CANCELLED', normalizedStatus: 'CANCELLED' }))).toBe(false);

    expect(isBookingCancellable(makeBooking({ type: 'HERITAGE', status: 'CONFIRMED', normalizedStatus: 'CONFIRMED' }))).toBe(true);
    expect(isBookingCancellable(makeBooking({ type: 'HERITAGE', status: 'COMPLETED', normalizedStatus: 'COMPLETED' }))).toBe(false);
  });

  it('dispatches Ride, Hotel, and Heritage cancellations to the authoritative backend endpoints', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: { get: () => null },
      json: async () => ({ success: true, data: { bookingStatus: 'CANCELLED' } }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    const rideRes = await PassengerBookingsService.cancelBooking(
      makeBooking({ id: 'ride-123', type: 'RIDE', status: 'REQUESTED', normalizedStatus: 'PENDING' }),
      'Changed plans'
    );
    expect(rideRes.success).toBe(true);
    expect(String((fetchMock.mock.calls[0] as any[])[0])).toContain('/rides/requests/ride-123/cancel');

    const hotelRes = await PassengerBookingsService.cancelBooking(
      makeBooking({ id: 'hot-1', reference: 'HTL-999', type: 'HOTEL', status: 'CONFIRMED', normalizedStatus: 'CONFIRMED' }),
      'Schedule changed'
    );
    expect(hotelRes.success).toBe(true);
    expect(String((fetchMock.mock.calls[1] as any[])[0])).toContain('/hotel-bookings/HTL-999/cancel');

    const tourRes = await PassengerBookingsService.cancelBooking(
      makeBooking({ id: 'her-1', reference: 'HER-777', type: 'HERITAGE', status: 'CONFIRMED', normalizedStatus: 'CONFIRMED' }),
      'Schedule changed'
    );
    expect(tourRes.success).toBe(true);
    expect(String((fetchMock.mock.calls[2] as any[])[0])).toContain('/heritage/bookings/HER-777/cancel');

    // Completed booking is rejected locally without calling backend
    const completedRes = await PassengerBookingsService.cancelBooking(
      makeBooking({ id: 'ride-done', type: 'RIDE', status: 'TRIP_COMPLETED', normalizedStatus: 'COMPLETED' })
    );
    expect(completedRes.success).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
