import { Request, Response } from 'express';
import { ApiResponse } from '../../core/response/apiResponse';
import { logger } from '../../core/logging/logger';
import { adminLiveRidesService } from './adminLiveRides.service';

export class AdminLiveRidesController {
  async listLiveRides(req: Request, res: Response): Promise<void> {
    try {
      const page = req.query.page ? Number(req.query.page) : 1;
      const limit = req.query.limit ? Number(req.query.limit) : 100;
      const subcityId = typeof req.query.subcityId === 'string' ? req.query.subcityId.trim() : undefined;

      const snapshot = await adminLiveRidesService.getLiveRidesSnapshot(
        { page, limit, subcityId },
        {
          actorId: req.user?.sub,
          ipAddress: req.ip,
          userAgent: req.get('user-agent'),
        }
      );

      ApiResponse.success(res, snapshot, 'Active live rides snapshot retrieved successfully');
    } catch (err: any) {
      logger.error({ err: err?.message }, '[AdminLiveRidesController] Failed to retrieve live rides');
      ApiResponse.serverError(res, 'Unable to retrieve active live rides');
    }
  }
}

export const adminLiveRidesController = new AdminLiveRidesController();
