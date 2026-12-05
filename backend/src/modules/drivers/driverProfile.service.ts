import { prisma } from '../../core/database/prisma';
import { AppError } from '../../core/errors/appError';
import { logger } from '../../core/logging/logger';
import { CloudinaryService } from '../../integrations/cloudinary/cloudinary.service';

const DRIVER_PROFILE_FOLDER = 'kings-taxi/drivers/profile';
const MAX_DIRECT_UPLOAD_BYTES = 5 * 1024 * 1024; // 5MB
const ALLOWED_DATA_URI_REGEX = /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/i;

export class DriverProfileService {
  /**
   * Generates a signed Cloudinary upload payload scoped to kings-taxi/drivers/profile
   * and prefixed with the authenticated driver's ID. Never exposes API_SECRET.
   */
  async getUploadSignature(driverId: string) {
    if (!driverId) {
      throw new AppError('Authenticated driver ID is required.', 401, 'UNAUTHORIZED');
    }
    const driver = await prisma.driver.findUnique({
      where: { id: driverId },
      select: { id: true, deletedAt: true },
    });
    if (!driver || driver.deletedAt) {
      throw new AppError('Driver account not found.', 404, 'DRIVER_NOT_FOUND');
    }

    const sig = CloudinaryService.generateUploadSignature(
      DRIVER_PROFILE_FOLDER,
      `driver_${driverId}`
    );

    return {
      ...sig,
      uploadUrl: `https://api.cloudinary.com/v1_1/${sig.cloudName}/image/upload`,
    };
  }

  /**
   * Validates and persists a Cloudinary profile image URL and publicId for the authenticated driver.
   * Safely cleans up the previous Cloudinary asset only after the DB update succeeds.
   */
  async updateProfileImage(
    driverId: string,
    payload: { imageUrl: string; publicId?: string | null }
  ) {
    if (!driverId) {
      throw new AppError('Authenticated driver ID is required.', 401, 'UNAUTHORIZED');
    }

    const imageUrl = (payload.imageUrl || '').trim();
    const publicId = payload.publicId ? payload.publicId.trim() : null;

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(imageUrl);
    } catch {
      throw new AppError('Invalid profile image URL.', 400, 'INVALID_IMAGE_URL');
    }

    if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
      throw new AppError('Profile image URL must use HTTPS.', 400, 'INVALID_IMAGE_URL');
    }

    const isCloudinaryHost =
      parsedUrl.hostname === 'res.cloudinary.com' ||
      parsedUrl.hostname.endsWith('.cloudinary.com');
    if (!isCloudinaryHost) {
      throw new AppError(
        'Profile image URL must be hosted on Cloudinary.',
        400,
        'INVALID_IMAGE_HOST'
      );
    }

    if (publicId) {
      const expectedMarker = `driver_${driverId}`;
      const inExpectedFolder =
        publicId.startsWith(`${DRIVER_PROFILE_FOLDER}/${expectedMarker}`) ||
        publicId.startsWith(expectedMarker);
      if (!inExpectedFolder) {
        throw new AppError(
          'Profile image publicId does not belong to the authenticated driver.',
          403,
          'FORBIDDEN_ASSET'
        );
      }
    }

    const existing = await prisma.driver.findUnique({
      where: { id: driverId },
      select: {
        id: true,
        deletedAt: true,
        profileImage: true,
        profileImagePublicId: true,
      },
    });

    if (!existing || existing.deletedAt) {
      throw new AppError('Driver account not found.', 404, 'DRIVER_NOT_FOUND');
    }

    const updated = await prisma.driver.update({
      where: { id: driverId },
      data: {
        profileImage: imageUrl,
        profileImagePublicId: publicId,
      },
      select: {
        id: true,
        fullName: true,
        email: true,
        phoneNumber: true,
        profileImage: true,
        profileImagePublicId: true,
      },
    });

    // Safely delete previous Cloudinary image only after DB persistence succeeds
    const oldPublicId = existing.profileImagePublicId;
    if (
      oldPublicId &&
      oldPublicId !== publicId &&
      oldPublicId.includes(`driver_${driverId}`)
    ) {
      CloudinaryService.deleteAsset(oldPublicId, 'image').catch((err) => {
        logger.warn(
          { driverId, oldPublicId, err: err?.message },
          '[DriverProfileService] Non-fatal previous Cloudinary cleanup failure'
        );
      });
    }

    return {
      id: updated.id,
      fullName: updated.fullName,
      email: updated.email || '',
      phone: updated.phoneNumber,
      profileImage: updated.profileImage,
      avatarUrl: updated.profileImage,
      profileImagePublicId: updated.profileImagePublicId,
    };
  }

  /**
   * Server-side direct upload fallback for Base64 Data URI images.
   * Enforces image format (jpeg/png/webp) and 5MB size limit before uploading to Cloudinary.
   */
  async uploadDirectProfileImage(driverId: string, imageBase64: string) {
    if (!driverId) {
      throw new AppError('Authenticated driver ID is required.', 401, 'UNAUTHORIZED');
    }

    const trimmed = (imageBase64 || '').trim();
    const match = ALLOWED_DATA_URI_REGEX.exec(trimmed);
    if (!match) {
      throw new AppError(
        'Unsupported image format. Please upload a JPEG, PNG, or WebP image.',
        400,
        'UNSUPPORTED_IMAGE_FORMAT'
      );
    }

    const base64Body = match[2];
    const estimatedBytes = Math.floor((base64Body.length * 3) / 4);
    if (estimatedBytes > MAX_DIRECT_UPLOAD_BYTES) {
      throw new AppError(
        'Image file is too large. Maximum allowed size is 5 MB.',
        400,
        'IMAGE_TOO_LARGE'
      );
    }

    const uploadRes = await CloudinaryService.uploadAsset(trimmed, {
      folder: DRIVER_PROFILE_FOLDER,
      publicId: `driver_${driverId}_${Date.now()}`,
      resourceType: 'image',
      tags: ['driver-profile', `driver-${driverId}`],
    });

    return this.updateProfileImage(driverId, {
      imageUrl: uploadRes.secureUrl || uploadRes.url,
      publicId: uploadRes.publicId,
    });
  }

  /**
   * Removes the authenticated driver's profile picture and cleans up the Cloudinary asset.
   */
  async removeProfileImage(driverId: string) {
    if (!driverId) {
      throw new AppError('Authenticated driver ID is required.', 401, 'UNAUTHORIZED');
    }

    const existing = await prisma.driver.findUnique({
      where: { id: driverId },
      select: { id: true, deletedAt: true, profileImagePublicId: true },
    });
    if (!existing || existing.deletedAt) {
      throw new AppError('Driver account not found.', 404, 'DRIVER_NOT_FOUND');
    }

    await prisma.driver.update({
      where: { id: driverId },
      data: {
        profileImage: null,
        profileImagePublicId: null,
      },
    });

    if (existing.profileImagePublicId && existing.profileImagePublicId.includes(`driver_${driverId}`)) {
      CloudinaryService.deleteAsset(existing.profileImagePublicId, 'image').catch((err) => {
        logger.warn(
          { driverId, publicId: existing.profileImagePublicId, err: err?.message },
          '[DriverProfileService] Non-fatal cleanup error on removeProfileImage'
        );
      });
    }

    return {
      id: driverId,
      profileImage: null,
      avatarUrl: null,
      profileImagePublicId: null,
    };
  }
}

export const driverProfileService = new DriverProfileService();
