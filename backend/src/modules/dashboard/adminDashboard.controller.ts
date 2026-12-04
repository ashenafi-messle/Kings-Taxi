import { Request, Response } from 'express';
import { ApiResponse } from '../../core/response/apiResponse';
import { AppError } from '../../core/errors/appError';
import { logger } from '../../core/logging/logger';
import { adminDashboardService } from './adminDashboard.service';

export class AdminDashboardController {
  async getOverview(req: Request, res: Response): Promise<void> {
    try {
      const preset = typeof req.query.preset === 'string' ? req.query.preset.trim() : '30d';
      const from = typeof req.query.from === 'string' ? req.query.from.trim() : undefined;
      const to = typeof req.query.to === 'string' ? req.query.to.trim() : undefined;

      const overview = await adminDashboardService.getOverview({ preset, from, to });
      ApiResponse.success(res, overview, 'Dashboard overview retrieved successfully');
    } catch (err: any) {
      if (err instanceof AppError) {
        ApiResponse.error(res, err.code || 'DASHBOARD_ERROR', err.message, err.statusCode);
        return;
      }
      logger.error({ err: err?.message }, '[AdminDashboardController] Failed to load overview');
      ApiResponse.serverError(res, 'Unable to retrieve dashboard overview');
    }
  }
}

export const adminDashboardController = new AdminDashboardController();
