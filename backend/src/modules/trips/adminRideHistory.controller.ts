import { Request, Response } from 'express';
import { z } from 'zod';
import { ApiResponse } from '../../core/response/apiResponse';
import { logger } from '../../core/logging/logger';
import { adminRideHistoryService, AdminRideHistoryQuery } from './adminRideHistory.service';

const statusSchema = z.enum(['ALL', 'TRIP_COMPLETED', 'CANCELLED', 'REJECTED', 'EXPIRED']);
const paymentMethodSchema = z.enum(['CASH', 'TELEBIRR', 'CBE_BIRR', 'CHAPA']);
const paymentStatusSchema = z.enum(['PENDING', 'PROCESSING', 'SUCCESS', 'FAILED', 'REFUNDED']);
const sortSchema = z.enum(['createdAt', 'startedAt', 'completedAt', 'cancelledAt']);

function parsePositiveInt(value: unknown, fallback: number, max?: number): number | null {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return null;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1) return null;
  return max ? Math.min(parsed, max) : parsed;
}

function parseDate(value: unknown): Date | null | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || value.trim() === '') return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export class AdminRideHistoryController {
  async list(req: Request, res: Response): Promise<void> {
    try {
      const page = parsePositiveInt(req.query.page, 1);
      const limit = parsePositiveInt(req.query.limit, 25, 100);
      if (!page || !limit) {
        ApiResponse.badRequest(res, 'Invalid pagination parameters');
        return;
      }

      const status = req.query.status === undefined
        ? 'ALL'
        : statusSchema.safeParse(req.query.status).success
          ? String(req.query.status)
          : null;
      if (!status) {
        ApiResponse.badRequest(res, 'Invalid ride status');
        return;
      }

      const paymentMethod = req.query.paymentMethod === undefined
        ? undefined
        : paymentMethodSchema.safeParse(req.query.paymentMethod).success
          ? String(req.query.paymentMethod)
          : null;
      if (paymentMethod === null) {
        ApiResponse.badRequest(res, 'Invalid payment method');
        return;
      }

      const paymentStatus = req.query.paymentStatus === undefined
        ? undefined
        : paymentStatusSchema.safeParse(req.query.paymentStatus).success
          ? String(req.query.paymentStatus)
          : null;
      if (paymentStatus === null) {
        ApiResponse.badRequest(res, 'Invalid payment status');
        return;
      }

      const sortBy = sortSchema.safeParse(req.query.sortBy ?? 'createdAt');
      if (!sortBy.success) {
        ApiResponse.badRequest(res, 'Invalid sort field');
        return;
      }
      const sortOrder = req.query.sortOrder === 'asc' ? 'asc' : req.query.sortOrder === 'desc' ? 'desc' : null;
      if (!sortOrder) {
        ApiResponse.badRequest(res, 'Invalid sort order');
        return;
      }

      const fromDate = parseDate(req.query.fromDate);
      const toDate = parseDate(req.query.toDate);
      if (fromDate === null || toDate === null) {
        ApiResponse.badRequest(res, 'Invalid date range');
        return;
      }
      if (fromDate && toDate && fromDate > toDate) {
        ApiResponse.badRequest(res, 'fromDate must be earlier than or equal to toDate');
        return;
      }

      const query: AdminRideHistoryQuery = {
        page,
        limit,
        status,
        search: typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 100) || undefined : undefined,
        passengerId: typeof req.query.passengerId === 'string' ? req.query.passengerId : undefined,
        driverId: typeof req.query.driverId === 'string' ? req.query.driverId : undefined,
        subcityId: typeof req.query.subcityId === 'string' ? req.query.subcityId : undefined,
        paymentMethod: paymentMethod || undefined,
        paymentStatus: paymentStatus || undefined,
        fromDate,
        toDate,
        sortBy: sortBy.data,
        sortOrder,
      };

      const context = { actorId: req.user?.sub, ipAddress: req.ip, userAgent: req.get('user-agent') };
      const [history, summary] = await Promise.all([
        adminRideHistoryService.list(query, context),
        adminRideHistoryService.getSummary(query),
      ]);

      ApiResponse.success(res, { ...history, summary }, 'Ride history retrieved successfully');
    } catch (err: any) {
      logger.error({ err: err?.message, path: req.originalUrl }, '[AdminRideHistoryController] Failed to retrieve history');
      ApiResponse.serverError(res, 'Unable to retrieve ride history');
    }
  }

  async detail(req: Request, res: Response): Promise<void> {
    try {
      const rideId = req.params.rideId?.trim();
      if (!rideId) {
        ApiResponse.badRequest(res, 'Ride ID or reference is required');
        return;
      }
      const detail = await adminRideHistoryService.getDetail(rideId, {
        actorId: req.user?.sub,
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });
      if (!detail) {
        ApiResponse.notFound(res, 'Historical ride record not found');
        return;
      }
      ApiResponse.success(res, detail, 'Ride history detail retrieved successfully');
    } catch (err: any) {
      logger.error({ err: err?.message, path: req.originalUrl }, '[AdminRideHistoryController] Failed to retrieve detail');
      ApiResponse.serverError(res, 'Unable to retrieve ride history detail');
    }
  }
}

export const adminRideHistoryController = new AdminRideHistoryController();
