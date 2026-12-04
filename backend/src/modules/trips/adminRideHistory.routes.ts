import { Router } from 'express';
import { authenticateToken, requireRole } from '../../core/middleware/auth.middleware';
import { adminRideHistoryController } from './adminRideHistory.controller';

export const adminRideHistoryRouter = Router();

adminRideHistoryRouter.use(authenticateToken, requireRole(['ADMIN', 'SUPER_ADMIN']));

adminRideHistoryRouter.get('/history', (req, res) => adminRideHistoryController.list(req, res));
adminRideHistoryRouter.get('/history/:rideId', (req, res) => adminRideHistoryController.detail(req, res));
