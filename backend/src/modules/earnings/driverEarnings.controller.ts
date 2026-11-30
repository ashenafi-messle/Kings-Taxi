import { Request, Response } from 'express';
import { DriverEarningStatus, DriverEarningTransactionType } from '@prisma/client';
import { driverEarningsService } from './driverEarnings.service';
import { ApiResponse } from '../../core/response/apiResponse';
import { AppError } from '../../core/errors/appError';
import { logger } from '../../core/logging/logger';

export class DriverEarningsController {
  async getOverview(req: Request, res: Response) {
    try {
      const driverId = req.user?.sub;
      if (!driverId) {
        return ApiResponse.error(res, 'UNAUTHORIZED', 'Driver authentication required.', 401);
      }
      const data = await driverEarningsService.getOverview(driverId);
      return ApiResponse.success(res, data, 'Driver earnings overview retrieved');
    } catch (err: any) {
      if (err instanceof AppError) {
        return ApiResponse.error(res, err.code, err.message, err.statusCode);
      }
      logger.error(
        {
          endpoint: 'GET /api/v1/driver/earnings/overview',
          requestId: (req.headers['x-request-id'] as string) || (res.locals?.requestId as string) || 'unknown',
          prismaCode: err?.code || null,
          err: err?.message,
          driverId: req.user?.sub,
        },
        '[DriverEarningsController] Overview error'
      );
      return ApiResponse.error(res, 'EARNINGS_OVERVIEW_ERROR', 'Failed to retrieve earnings overview.', 500);
    }
  }

  async getHistory(req: Request, res: Response) {
    try {
      const driverId = req.user?.sub;
      if (!driverId) {
        return ApiResponse.error(res, 'UNAUTHORIZED', 'Driver authentication required.', 401);
      }

      const { page, limit, period, startDate, endDate, transactionType, status } = req.query;
      const data = await driverEarningsService.getHistory(driverId, {
        page: page !== undefined ? Number(page) : undefined,
        limit: limit !== undefined ? Number(limit) : undefined,
        period: period as any,
        startDate: startDate ? String(startDate) : undefined,
        endDate: endDate ? String(endDate) : undefined,
        transactionType: transactionType ? (String(transactionType).toUpperCase() as DriverEarningTransactionType) : undefined,
        status: status ? (String(status).toUpperCase() as DriverEarningStatus) : undefined,
      });

      return ApiResponse.success(res, data, 'Driver earnings history retrieved');
    } catch (err: any) {
      if (err instanceof AppError) {
        return ApiResponse.error(res, err.code, err.message, err.statusCode);
      }
      logger.error(
        {
          endpoint: 'GET /api/v1/driver/earnings/history',
          requestId: (req.headers['x-request-id'] as string) || (res.locals?.requestId as string) || 'unknown',
          prismaCode: err?.code || null,
          err: err?.message,
          driverId: req.user?.sub,
        },
        '[DriverEarningsController] History error'
      );
      return ApiResponse.error(res, 'EARNINGS_HISTORY_ERROR', 'Failed to retrieve earnings history.', 500);
    }
  }

  async getTransactionDetail(req: Request, res: Response) {
    try {
      const driverId = req.user?.sub;
      if (!driverId) {
        return ApiResponse.error(res, 'UNAUTHORIZED', 'Driver authentication required.', 401);
      }
      const data = await driverEarningsService.getTransactionDetail(driverId, req.params.transactionId);
      return ApiResponse.success(res, data, 'Driver earning transaction retrieved');
    } catch (err: any) {
      if (err instanceof AppError) {
        return ApiResponse.error(res, err.code, err.message, err.statusCode);
      }
      logger.error(
        {
          endpoint: 'GET /api/v1/driver/earnings/:transactionId',
          requestId: (req.headers['x-request-id'] as string) || (res.locals?.requestId as string) || 'unknown',
          prismaCode: err?.code || null,
          err: err?.message,
          driverId: req.user?.sub,
        },
        '[DriverEarningsController] Detail error'
      );
      return ApiResponse.error(res, 'EARNINGS_DETAIL_ERROR', 'Failed to retrieve transaction detail.', 500);
    }
  }
}

export const driverEarningsController = new DriverEarningsController();
