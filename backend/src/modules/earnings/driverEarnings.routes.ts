import { Router } from 'express';
import { authenticateDriver } from '../../core/middleware/auth.middleware';
import { globalRateLimiter } from '../../core/middleware/rateLimiter';
import { driverEarningsController } from './driverEarnings.controller';

export const driverEarningsRouter = Router();

driverEarningsRouter.use(authenticateDriver);
driverEarningsRouter.use(globalRateLimiter);

/**
 * @openapi
 * /api/v1/driver/earnings/overview:
 *   get:
 *     tags:
 *       - Driver Earnings
 *     summary: Get authenticated driver earnings overview
 *     description: >
 *       Returns authoritative server-calculated earnings totals in ETB using Africa/Addis_Ababa
 *       calendar boundaries. totalEarnings and availableBalance reflect lifetime net CONFIRMED
 *       ledger entries; pendingEarnings reflects PENDING entries awaiting payment confirmation.
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Authoritative driver earnings summary
 *       401:
 *         description: Driver authentication required
 */
driverEarningsRouter.get('/overview', (req, res) => driverEarningsController.getOverview(req, res));

/**
 * @openapi
 * /api/v1/driver/earnings/history:
 *   get:
 *     tags:
 *       - Driver Earnings
 *     summary: Get paginated driver earning ledger history
 *     description: >
 *       Retrieves paginated financial ledger entries owned by the authenticated driver with
 *       server-side period (today, week, month, custom, all), transactionType, and status filtering.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           default: 1
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 20
 *       - in: query
 *         name: period
 *         schema:
 *           type: string
 *           enum: [today, week, month, custom, all]
 *       - in: query
 *         name: startDate
 *         schema:
 *           type: string
 *           example: "2026-11-01"
 *       - in: query
 *         name: endDate
 *         schema:
 *           type: string
 *           example: "2026-11-30"
 *       - in: query
 *         name: transactionType
 *         schema:
 *           type: string
 *           enum: [TRIP_EARNING, PLATFORM_COMMISSION, ADJUSTMENT_CREDIT, ADJUSTMENT_DEBIT, REFUND_REVERSAL]
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [PENDING, CONFIRMED, REVERSED]
 *     responses:
 *       200:
 *         description: Paginated driver earnings ledger history
 *       400:
 *         description: Invalid filter or date range
 *       401:
 *         description: Driver authentication required
 */
driverEarningsRouter.get('/history', (req, res) => driverEarningsController.getHistory(req, res));

/**
 * @openapi
 * /api/v1/driver/earnings/{transactionId}:
 *   get:
 *     tags:
 *       - Driver Earnings
 *     summary: Get driver earning transaction detail
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: transactionId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     responses:
 *       200:
 *         description: Earning transaction detail
 *       404:
 *         description: Transaction not found
 */
driverEarningsRouter.get('/:transactionId', (req, res) =>
  driverEarningsController.getTransactionDetail(req, res)
);
