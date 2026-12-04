import { Router } from 'express';
import { authenticateToken, requireRole } from '../../core/middleware/auth.middleware';
import { adminDashboardController } from './adminDashboard.controller';

export const adminDashboardRouter = Router();

adminDashboardRouter.use(authenticateToken, requireRole(['ADMIN', 'SUPER_ADMIN']));

adminDashboardRouter.get('/overview', (req, res) =>
  adminDashboardController.getOverview(req, res)
);
