import { Request, Response } from 'express';
import { z } from 'zod';
import { ApiResponse } from '../../core/response/apiResponse';
import { AppError } from '../../core/errors/appError';
import { driverProfileService } from './driverProfile.service';

const updateImageSchema = z.object({
  imageUrl: z.string().url().max(2000),
  publicId: z.string().min(1).max(255).optional().nullable(),
});

const directUploadSchema = z.object({
  imageBase64: z.string().min(32),
});

export class DriverProfileController {
  async getUploadSignature(req: Request, res: Response): Promise<void> {
    try {
      const driverId = req.user?.sub;
      if (!driverId) {
        ApiResponse.error(res, 'UNAUTHORIZED', 'Driver authentication required', 401);
        return;
      }
      const data = await driverProfileService.getUploadSignature(driverId);
      ApiResponse.success(res, data, 'Cloudinary upload signature generated');
    } catch (err: any) {
      if (err instanceof AppError) {
        ApiResponse.error(res, err.code, err.message, err.statusCode);
        return;
      }
      ApiResponse.serverError(res, 'Failed to generate upload signature');
    }
  }

  async updateProfileImage(req: Request, res: Response): Promise<void> {
    try {
      const driverId = req.user?.sub;
      if (!driverId) {
        ApiResponse.error(res, 'UNAUTHORIZED', 'Driver authentication required', 401);
        return;
      }
      const parsed = updateImageSchema.safeParse(req.body);
      if (!parsed.success) {
        ApiResponse.error(
          res,
          'VALIDATION_ERROR',
          parsed.error.errors[0]?.message || 'Invalid image payload',
          400
        );
        return;
      }
      const updated = await driverProfileService.updateProfileImage(driverId, parsed.data);
      ApiResponse.success(res, updated, 'Driver profile image updated successfully');
    } catch (err: any) {
      if (err instanceof AppError) {
        ApiResponse.error(res, err.code, err.message, err.statusCode);
        return;
      }
      ApiResponse.serverError(res, 'Failed to update driver profile image');
    }
  }

  async uploadDirectProfileImage(req: Request, res: Response): Promise<void> {
    try {
      const driverId = req.user?.sub;
      if (!driverId) {
        ApiResponse.error(res, 'UNAUTHORIZED', 'Driver authentication required', 401);
        return;
      }
      const parsed = directUploadSchema.safeParse(req.body);
      if (!parsed.success) {
        ApiResponse.error(res, 'VALIDATION_ERROR', 'Valid base64 image data is required', 400);
        return;
      }
      const updated = await driverProfileService.uploadDirectProfileImage(
        driverId,
        parsed.data.imageBase64
      );
      ApiResponse.success(res, updated, 'Driver profile image uploaded successfully');
    } catch (err: any) {
      if (err instanceof AppError) {
        ApiResponse.error(res, err.code, err.message, err.statusCode);
        return;
      }
      ApiResponse.serverError(res, 'Failed to upload driver profile image');
    }
  }

  async removeProfileImage(req: Request, res: Response): Promise<void> {
    try {
      const driverId = req.user?.sub;
      if (!driverId) {
        ApiResponse.error(res, 'UNAUTHORIZED', 'Driver authentication required', 401);
        return;
      }
      const result = await driverProfileService.removeProfileImage(driverId);
      ApiResponse.success(res, result, 'Driver profile image removed');
    } catch (err: any) {
      if (err instanceof AppError) {
        ApiResponse.error(res, err.code, err.message, err.statusCode);
        return;
      }
      ApiResponse.serverError(res, 'Failed to remove driver profile image');
    }
  }
}

export const driverProfileController = new DriverProfileController();
