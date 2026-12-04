import { Router } from 'express';
import { authenticateToken, requireRole } from '../../core/middleware/auth.middleware';
import { adminLiveRidesController } from './adminLiveRides.controller';

export const adminLiveRidesRouter = Router();

adminLiveRidesRouter.use(authenticateToken, requireRole(['ADMIN', 'SUPER_ADMIN']));

adminLiveRidesRouter.get('/', (req, res) => adminLiveRidesController.listLiveRides(req, res));
