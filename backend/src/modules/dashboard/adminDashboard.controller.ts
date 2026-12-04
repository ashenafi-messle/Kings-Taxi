import { Request, Response } from 'express';
import { ApiResponse } from '../../core/response/apiResponse';
import { logger } from '../../core/logging/logger';
import { adminDashboardService, DashboardRange } from './adminDashboard.service';

type Preset = 'today' | '7d' | '30d' | 'month' | 'custom';

function parseRange(req: Request): DashboardRange | null {
  const presetValue = typeof req.query.preset === 'string' ? req.query.preset : '30d';
  const preset = (['today', '7d', '30d', 'month', 'custom'].includes(presetValue)
    ? presetValue
    : null) as Preset | null;
  if (!preset) return null;

  const now = new Date();
  let from: Date;
  let to = new Date(now);

  if (preset === 'today') {
    from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  } else if (preset === '7d') {
    from = new Date(to.getTime() - 7 * 24 * 60 * 60 * 1000);
  } else if (preset === '30d') {
    from = new Date(to.getTime() - 30 * 24 * 60 * 60 * 1000);
  } else if (preset === 'month') {
    from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  } else {
    if (typeof req.query.from !== 'string' || typeof req.query.to !== 'string') return null;
    from = new Date(req.query.from);
    to = new Date(req.query.to);
  }

  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from > to) return null;
  if (preset === 'custom') {
    const maxMs = 366 * 24 * 60 * 60 * 1000;
    if (to.getTime() - from.getTime() > maxMs) return null;
  }

  return { from, to, preset, timezone: 'UTC' };
}

export class AdminDashboardController {
  async overview(req: Request, res: Response): Promise<void> {
    try {
      const range = parseRange(req);
      if (!range) {
        ApiResponse.badRequest(res, 'Invalid or excessively large dashboard date range');
        return;
      }
      const overview = await adminDashboardService.getOverview(range);
      ApiResponse.success(res, overview, 'Super Admin dashboard overview retrieved successfully');
    } catch (err: any) {
      logger.error({ err: err?.message, path: req.originalUrl }, '[AdminDashboardController] Failed to retrieve overview');
      ApiResponse.serverError(res, 'Unable to retrieve dashboard overview');
    }
  }
}

export const adminDashboardController = new AdminDashboardController();
