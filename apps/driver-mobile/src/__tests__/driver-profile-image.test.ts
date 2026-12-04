import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({
  Platform: { OS: 'web' },
  Linking: { openSettings: vi.fn() },
}));

vi.mock('expo-image-picker', () => ({
  requestMediaLibraryPermissionsAsync: vi.fn(),
  requestCameraPermissionsAsync: vi.fn(),
  launchImageLibraryAsync: vi.fn(),
  launchCameraAsync: vi.fn(),
}));

vi.mock('expo-image-manipulator', () => ({
  SaveFormat: { JPEG: 'jpeg' },
  manipulateAsync: vi.fn(),
}));

vi.mock('../services/backgroundLocationTask', () => ({
  startBackgroundTripTracking: vi.fn(async () => true),
  stopBackgroundTripTracking: vi.fn(async () => {}),
}));

vi.mock('../services/driverSocketService', () => ({
  driverSocketClient: {
    connect: vi.fn(),
    disconnect: vi.fn(),
    joinRideRoom: vi.fn(),
    leaveRideRoom: vi.fn(),
  },
}));

vi.mock('../utils/secureStorage', () => ({
  DriverTokenStorage: {
    getAccessToken: vi.fn(async () => 'driver-jwt'),
    getRefreshToken: vi.fn(async () => 'driver-refresh'),
    saveTokens: vi.fn(),
    clearTokens: vi.fn(),
  },
  DriverPreferenceStorage: {
    getRememberedEmail: vi.fn(async () => ''),
    setRememberedEmail: vi.fn(),
    getActiveBgRideId: vi.fn(async () => null),
    setActiveBgRideId: vi.fn(),
  },
}));

import {
  isSupportedImageAsset,
  uploadDriverProfileImage,
} from '../services/driverProfileService';
import { useDriverStore } from '../store/useDriverStore';

describe('Driver Mobile Profile Picture Upload & Store Sync', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('validates supported image formats (JPEG, PNG, WebP) and rejects unsupported formats', () => {
    expect(isSupportedImageAsset({ uri: 'file:///photo.jpg', mimeType: 'image/jpeg' })).toBe(true);
    expect(isSupportedImageAsset({ uri: 'file:///photo.png', mimeType: 'image/png' })).toBe(true);
    expect(isSupportedImageAsset({ uri: 'file:///photo.webp', mimeType: 'image/webp' })).toBe(true);
    expect(isSupportedImageAsset({ uri: 'file:///anim.gif', mimeType: 'image/gif' })).toBe(false);
    expect(isSupportedImageAsset({ uri: 'file:///doc.pdf', mimeType: 'application/pdf' })).toBe(false);
  });

  it('uploads signed image to Cloudinary and persists URL to backend PostgreSQL endpoint', async () => {
    const fetchMock = vi
      .fn()
      // 1. upload-signature
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: { get: () => null },
        json: async () => ({
          success: true,
          data: {
            cloudName: 'kings-cloud',
            apiKey: 'real-public-key',
            timestamp: 1700000000,
            signature: 'sig123',
            folder: 'kings-taxi/drivers/profile',
            publicId: 'driver_drv-1_1700000000_ab',
            uploadUrl: 'https://api.cloudinary.com/v1_1/kings-cloud/image/upload',
          },
        }),
      })
      // 2. Cloudinary upload
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          secure_url: 'https://res.cloudinary.com/kings-cloud/image/upload/v1/driver_drv-1.jpg',
          public_id: 'kings-taxi/drivers/profile/driver_drv-1_1700000000_ab',
        }),
      })
      // 3. PATCH /drivers/me/profile-image
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: { get: () => null },
        json: async () => ({
          success: true,
          data: {
            id: 'drv-1',
            profileImage: 'https://res.cloudinary.com/kings-cloud/image/upload/v1/driver_drv-1.jpg',
            avatarUrl: 'https://res.cloudinary.com/kings-cloud/image/upload/v1/driver_drv-1.jpg',
            profileImagePublicId: 'kings-taxi/drivers/profile/driver_drv-1_1700000000_ab',
          },
        }),
      });

    vi.stubGlobal('fetch', fetchMock);

    const result = await uploadDriverProfileImage({
      uri: 'file:///compressed.jpg',
      base64DataUri: 'data:image/jpeg;base64,/9j/4AAQ',
      width: 800,
      height: 800,
      estimatedBytes: 1024,
      mimeType: 'image/jpeg',
    });

    expect(result.avatarUrl).toBe(
      'https://res.cloudinary.com/kings-cloud/image/upload/v1/driver_drv-1.jpg'
    );
    expect(fetchMock).toHaveBeenCalledTimes(3);

    useDriverStore.setState({
      profile: {
        id: 'drv-1',
        driverCode: 'DRV-1',
        fullName: 'Abebe',
        email: 'a@b.et',
        phone: '+251911000000',
        avatarUrl: '',
        city: 'Gondar',
        verificationStatus: 'VERIFIED',
        rating: 5,
        totalTrips: 10,
        acceptanceRate: 95,
        vehicle: { make: 'Toyota', model: 'Corolla', year: 2022, color: 'Silver', plateNumber: '3-A123', serviceTier: 'Standard' },
        license: { licenseNumber: 'LIC-1', expiryDate: '2028-01-01', issuingAuthority: 'ETA' },
      },
    });
    useDriverStore.getState().updateProfileAvatar(result.avatarUrl);
    expect(useDriverStore.getState().profile?.avatarUrl).toBe(result.avatarUrl);
  });
});
