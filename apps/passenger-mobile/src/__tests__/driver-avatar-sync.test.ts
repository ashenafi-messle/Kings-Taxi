import { describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({
  Platform: { OS: 'web' },
  StyleSheet: { create: (s: any) => s },
  View: 'View',
  Image: 'Image',
  AppState: {
    currentState: 'active',
    addEventListener: vi.fn(() => ({ remove: vi.fn() })),
  },
}));

vi.mock('lucide-react-native', () => ({
  User: 'User',
}));

vi.mock('../theme', () => ({
  theme: {
    colors: {
      textMuted: '#6B7280',
      borderGold: '#D4AF37',
    },
  },
}));

vi.mock('../stores/auth.store', () => ({
  registerLogoutCleanup: vi.fn(),
  useAuthStore: {
    getState: () => ({ token: 'test-token', isAuthenticated: true }),
  },
}));

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn(async () => null),
    setItem: vi.fn(async () => {}),
    removeItem: vi.fn(async () => {}),
  },
}));

import { optimizeCloudinaryAvatarUrl } from '../components/DriverAvatar';
import { useRideStore } from '../stores/ride.store';

describe('Passenger Driver Avatar Optimization & Realtime Sync', () => {
  it('optimizes Cloudinary URLs and returns null for invalid or empty URLs', () => {
    const cloudUrl =
      'https://res.cloudinary.com/kings-cloud/image/upload/v1700000/kings-taxi/drivers/profile/driver_1.jpg';
    const optimized = optimizeCloudinaryAvatarUrl(cloudUrl, 48);
    expect(optimized).toContain('/image/upload/f_auto,q_auto,w_96,h_96,c_fill,g_face/');

    expect(optimizeCloudinaryAvatarUrl(null)).toBeNull();
    expect(optimizeCloudinaryAvatarUrl('')).toBeNull();
    expect(optimizeCloudinaryAvatarUrl('not-a-url')).toBeNull();
  });

  it('syncs driver profileImage from onDriverApproved and realtime socket events without hardcoded fake URLs', () => {
    useRideStore.setState({
      currentRide: {
        id: 'ride-1',
        status: 'WAITING_FOR_DRIVER',
        pickup: {
          id: 'p1',
          title: 'Maraki',
          subtitle: 'Sub',
          address: 'Maraki',
          coordinates: { latitude: 12.6, longitude: 37.45 },
          city: 'Gondar',
        },
        destination: {
          id: 'd1',
          title: 'Piasa',
          subtitle: 'Sub',
          address: 'Piasa',
          coordinates: { latitude: 12.61, longitude: 37.46 },
          city: 'Gondar',
        },
        estimatedPrice: 150,
        distanceKm: 3,
        estimatedDurationMins: 8,
        createdAt: new Date().toISOString(),
      },
    });

    // 1. Driver without profile image -> photoUrl stays '' (never fake Unsplash)
    useRideStore.getState().onDriverApproved({
      id: 'drv-1',
      fullName: 'Kebede',
      profileImage: null,
      rating: 4.9,
      totalTrips: 42,
      availabilityStatus: 'AVAILABLE',
      vehicle: {
        plateNumber: '3-A99999',
        vehicleModel: 'Toyota Corolla',
        vehicleColor: 'White',
        vehicleType: 'STANDARD_SEDAN',
        seatingCapacity: 4,
      },
      subcities: [],
    });

    expect(useRideStore.getState().currentRide?.driver?.photoUrl).toBe('');

    // 2. Socket event with real Cloudinary profileImage updates driver photoUrl
    useRideStore.getState().applyRealtimeRideEvent(
      {
        id: 'ride-1',
        driver: {
          id: 'drv-1',
          fullName: 'Kebede',
          profileImage:
            'https://res.cloudinary.com/kings-cloud/image/upload/v1/kings-taxi/drivers/profile/driver_drv-1.jpg',
        },
      },
      'DRIVER_ARRIVING'
    );

    expect(useRideStore.getState().currentRide?.driver?.photoUrl).toBe(
      'https://res.cloudinary.com/kings-cloud/image/upload/v1/kings-taxi/drivers/profile/driver_drv-1.jpg'
    );
  });
});
