import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockPrisma, mockCloudinary } = vi.hoisted(() => ({
  mockPrisma: {
    driver: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
  },
  mockCloudinary: {
    generateUploadSignature: vi.fn(),
    uploadAsset: vi.fn(),
    deleteAsset: vi.fn(),
  },
}));

vi.mock('../../src/core/database/prisma', () => ({
  prisma: mockPrisma,
}));

vi.mock('../../src/integrations/cloudinary/cloudinary.service', () => ({
  CloudinaryService: mockCloudinary,
}));

vi.mock('../../src/core/logging/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { driverProfileService } from '../../src/modules/drivers/driverProfile.service';

describe('Driver Profile Picture Backend & Cloudinary Integration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('generates scoped Cloudinary upload signature without exposing API secret', async () => {
    mockPrisma.driver.findUnique.mockResolvedValue({ id: 'drv-1', deletedAt: null });
    mockCloudinary.generateUploadSignature.mockReturnValue({
      cloudName: 'kings-cloud',
      apiKey: 'pub-key',
      timestamp: 1700000000,
      signature: 'signed-sha1',
      folder: 'kings-taxi/drivers/profile',
      publicId: 'driver_drv-1_1700000000_ab12',
    });

    const res = await driverProfileService.getUploadSignature('drv-1');
    expect(mockCloudinary.generateUploadSignature).toHaveBeenCalledWith(
      'kings-taxi/drivers/profile',
      'driver_drv-1'
    );
    expect(res.uploadUrl).toBe('https://api.cloudinary.com/v1_1/kings-cloud/image/upload');
    expect((res as any).apiSecret).toBeUndefined();
  });

  it('rejects non-Cloudinary hosts and foreign publicIds belonging to another driver', async () => {
    await expect(
      driverProfileService.updateProfileImage('drv-1', {
        imageUrl: 'https://evil.example.com/avatar.jpg',
        publicId: 'kings-taxi/drivers/profile/driver_drv-1_123',
      })
    ).rejects.toMatchObject({ code: 'INVALID_IMAGE_HOST', statusCode: 400 });

    await expect(
      driverProfileService.updateProfileImage('drv-1', {
        imageUrl: 'https://res.cloudinary.com/kings-cloud/image/upload/v1/avatar.jpg',
        publicId: 'kings-taxi/drivers/profile/driver_OTHER_123',
      })
    ).rejects.toMatchObject({ code: 'FORBIDDEN_ASSET', statusCode: 403 });
  });

  it('persists new profileImage and deletes old Cloudinary asset only after DB update succeeds', async () => {
    mockPrisma.driver.findUnique.mockResolvedValue({
      id: 'drv-1',
      deletedAt: null,
      profileImage: 'https://res.cloudinary.com/kings-cloud/image/upload/v1/old.jpg',
      profileImagePublicId: 'kings-taxi/drivers/profile/driver_drv-1_old',
    });
    mockPrisma.driver.update.mockResolvedValue({
      id: 'drv-1',
      fullName: 'Abebe Bikila',
      email: 'abebe@kingstaxi.et',
      phoneNumber: '+251911223344',
      profileImage: 'https://res.cloudinary.com/kings-cloud/image/upload/v2/new.jpg',
      profileImagePublicId: 'kings-taxi/drivers/profile/driver_drv-1_new',
    });
    mockCloudinary.deleteAsset.mockRejectedValue(new Error('Cloudinary delete timeout'));

    const res = await driverProfileService.updateProfileImage('drv-1', {
      imageUrl: 'https://res.cloudinary.com/kings-cloud/image/upload/v2/new.jpg',
      publicId: 'kings-taxi/drivers/profile/driver_drv-1_new',
    });

    expect(res.avatarUrl).toBe('https://res.cloudinary.com/kings-cloud/image/upload/v2/new.jpg');
    expect(mockCloudinary.deleteAsset).toHaveBeenCalledWith(
      'kings-taxi/drivers/profile/driver_drv-1_old',
      'image'
    );
  });

  it('rejects unsupported direct upload formats and persists valid JPEG uploads', async () => {
    await expect(
      driverProfileService.uploadDirectProfileImage('drv-1', 'data:image/gif;base64,R0lGODlhAQAB')
    ).rejects.toMatchObject({ code: 'UNSUPPORTED_IMAGE_FORMAT', statusCode: 400 });

    mockCloudinary.uploadAsset.mockResolvedValue({
      url: 'http://res.cloudinary.com/kings-cloud/image/upload/v3/p.jpg',
      secureUrl: 'https://res.cloudinary.com/kings-cloud/image/upload/v3/p.jpg',
      publicId: 'kings-taxi/drivers/profile/driver_drv-1_3',
      format: 'jpg',
      bytes: 1200,
      resourceType: 'image',
    });
    mockPrisma.driver.findUnique.mockResolvedValue({
      id: 'drv-1',
      deletedAt: null,
      profileImage: null,
      profileImagePublicId: null,
    });
    mockPrisma.driver.update.mockResolvedValue({
      id: 'drv-1',
      fullName: 'Abebe Bikila',
      email: 'abebe@kingstaxi.et',
      phoneNumber: '+251911223344',
      profileImage: 'https://res.cloudinary.com/kings-cloud/image/upload/v3/p.jpg',
      profileImagePublicId: 'kings-taxi/drivers/profile/driver_drv-1_3',
    });

    const uploaded = await driverProfileService.uploadDirectProfileImage(
      'drv-1',
      'data:image/jpeg;base64,/9j/4AAQSkZJRg=='
    );
    expect(uploaded.profileImage).toBe(
      'https://res.cloudinary.com/kings-cloud/image/upload/v3/p.jpg'
    );
  });
});
