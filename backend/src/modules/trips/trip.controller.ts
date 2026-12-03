import { Request, Response } from 'express';
import { tripService } from './trip.service';
import { ApiResponse } from '../../core/response/apiResponse';
import { logger } from '../../core/logging/logger';
import { AppError } from '../../core/errors/appError';

export class TripController {
  /**
   * POST /api/v1/trips/:rideId/start
   */
  async startJourney(req: Request, res: Response): Promise<void> {
    const requestId =
      (req.headers['x-request-id'] as string) ||
      (res.locals?.requestId as string) ||
      'unknown';
    const rideId = req.params.rideId;
    const driverId = req.user?.sub;
    logger.info({ requestId, rideId, driverId, stage: 'REQUEST_RECEIVED' }, '[TRIP_START] REQUEST_RECEIVED');
    try {
      const { latitude, longitude, accuracy } = req.body || {};

      if (!driverId) {
        ApiResponse.unauthorized(res, 'Driver authentication required');
        return;
      }

      const hasCoordinates =
        latitude !== undefined &&
        latitude !== null &&
        longitude !== undefined &&
        longitude !== null;
      const initialLocation = hasCoordinates
        ? {
            latitude: Number(latitude),
            longitude: Number(longitude),
            accuracy:
              accuracy !== undefined && accuracy !== null
                ? Number(accuracy)
                : undefined,
          }
        : null;

      const started = await tripService.startJourney(rideId, driverId, initialLocation);

      logger.info({ requestId, rideId, driverId, stage: 'SUCCESS' }, '[TRIP_START] SUCCESS');
      ApiResponse.success(res, started, 'Journey started successfully. GPS tracking session active.');
    } catch (err: any) {
      logger.error(
        {
          requestId,
          rideId,
          driverId,
          stage: 'FAILED',
          errorName: err?.name,
          errorCode: err?.code,
          errorMessage: err?.message,
        },
        '[TRIP_START] FAILED'
      );
      const msg = err.message || '';
      if (msg.startsWith('RIDE_NOT_FOUND')) {
        ApiResponse.notFound(res, msg.split(': ')[1] || msg);
        return;
      }
      if (msg.startsWith('UNAUTHORIZED_DRIVER')) {
        ApiResponse.forbidden(res, msg.split(': ')[1] || msg);
        return;
      }
      if (msg.startsWith('CANNOT_START') || msg.startsWith('INVALID_COORDINATES')) {
        ApiResponse.badRequest(res, msg.split(': ')[1] || msg);
        return;
      }
      ApiResponse.serverError(res, 'Unable to start journey');
    }
  }

  /**
   * POST /api/v1/trips/:rideId/location
   */
  async ingestLocation(req: Request, res: Response): Promise<void> {
    try {
      const driverId = req.user?.sub;
      const { rideId } = req.params;
      const { samples } = req.body;

      if (!driverId) {
        ApiResponse.unauthorized(res, 'Driver authentication required');
        return;
      }

      const sampleList = Array.isArray(samples) ? samples : [req.body];
      const result = await tripService.ingestLocationSamples(rideId, driverId, sampleList);

      ApiResponse.success(res, result, 'Location samples ingested successfully');
    } catch (err: any) {
      logger.error({ err }, 'Failed to ingest location samples');
      const msg = err.message || '';
      if (msg.startsWith('NO_ACTIVE_SESSION') || msg.startsWith('INVALID_COORDINATES')) {
        ApiResponse.badRequest(res, msg.split(': ')[1] || msg);
        return;
      }
      if (msg.startsWith('UNAUTHORIZED_DRIVER')) {
        ApiResponse.forbidden(res, msg.split(': ')[1] || msg);
        return;
      }
      ApiResponse.serverError(res, 'Unable to ingest location samples');
    }
  }

  /**
   * POST /api/v1/trips/:rideId/change-destination
   */
  async changeDestination(req: Request, res: Response): Promise<void> {
    try {
      const passengerId = req.user?.sub;
      const { rideId } = req.params;
      const { newDestination, newLatitude, newLongitude } = req.body;

      if (!passengerId) {
        ApiResponse.unauthorized(res, 'Passenger authentication required');
        return;
      }

      if (!newDestination || newLatitude === undefined || newLongitude === undefined) {
        ApiResponse.badRequest(res, 'newDestination, newLatitude, and newLongitude are required');
        return;
      }

      const result = await tripService.requestDestinationChange(rideId, passengerId, {
        newDestination,
        newLatitude: Number(newLatitude),
        newLongitude: Number(newLongitude),
      });

      ApiResponse.success(
        res,
        result,
        'Destination change proposal submitted to driver with updated fare calculation'
      );
    } catch (err: any) {
      logger.error({ err }, 'Failed to request destination change');
      const msg = err.message || '';
      if (msg.startsWith('RIDE_NOT_FOUND')) {
        ApiResponse.notFound(res, msg.split(': ')[1] || msg);
        return;
      }
      if (msg.startsWith('FORBIDDEN')) {
        ApiResponse.forbidden(res, msg.split(': ')[1] || msg);
        return;
      }
      if (msg.startsWith('CANNOT_CHANGE')) {
        ApiResponse.badRequest(res, msg.split(': ')[1] || msg);
        return;
      }
      ApiResponse.serverError(res, 'Unable to request destination change');
    }
  }

  /**
   * POST /api/v1/trips/:rideId/destination-change/respond
   */
  async respondDestinationChange(req: Request, res: Response): Promise<void> {
    try {
      const driverId = req.user?.sub;
      const { rideId } = req.params;
      const { revisionId, approve } = req.body;

      if (!driverId) {
        ApiResponse.unauthorized(res, 'Driver authentication required');
        return;
      }

      if (!revisionId || approve === undefined) {
        ApiResponse.badRequest(res, 'revisionId and approve (boolean) are required');
        return;
      }

      const result = await tripService.respondToDestinationChange(rideId, driverId, revisionId, Boolean(approve));
      ApiResponse.success(
        res,
        result,
        approve ? 'Destination change approved and applied' : 'Destination change rejected'
      );
    } catch (err: any) {
      logger.error({ err }, 'Failed to respond to destination change');
      const msg = err.message || '';
      if (msg.startsWith('RIDE_NOT_FOUND')) {
        ApiResponse.notFound(res, msg.split(': ')[1] || msg);
        return;
      }
      if (msg.startsWith('UNAUTHORIZED_DRIVER')) {
        ApiResponse.forbidden(res, msg.split(': ')[1] || msg);
        return;
      }
      if (msg.startsWith('REVISION_NOT_PENDING')) {
        ApiResponse.badRequest(res, msg.split(': ')[1] || msg);
        return;
      }
      ApiResponse.serverError(res, 'Unable to respond to destination change');
    }
  }

  /**
   * POST /api/v1/trips/:rideId/complete
   */
  async completeJourney(req: Request, res: Response): Promise<void> {
    const requestId = (req.headers['x-request-id'] as string) || (res.locals?.requestId as string) || 'unknown';
    const driverId = req.user?.sub;
    const { rideId } = req.params;

    logger.info({ stage: 'REQUEST_RECEIVED', requestId, rideId, driverId }, '[TRIP_COMPLETION] REQUEST_RECEIVED');

    try {
      if (!driverId) {
        logger.warn({ stage: 'AUTH_VALIDATION', requestId, rideId }, '[TRIP_COMPLETION] AUTH_VALIDATION failed');
        ApiResponse.unauthorized(res, 'Driver authentication required');
        return;
      }

      const { latitude, longitude, accuracy } = req.body || {};
      const finalLocation =
        latitude !== undefined && latitude !== null && longitude !== undefined && longitude !== null
          ? {
              latitude: Number(latitude),
              longitude: Number(longitude),
              accuracy: accuracy !== undefined && accuracy !== null ? Number(accuracy) : undefined,
            }
          : undefined;

      const result = await tripService.completeJourney(rideId, driverId, finalLocation);
      logger.info({ stage: 'SUCCESS', requestId, rideId, driverId }, '[TRIP_COMPLETION] SUCCESS');
      ApiResponse.success(res, result, 'Journey completed successfully. Final fare calculated.');
    } catch (err: any) {
      logger.error(
        {
          endpoint: 'POST /api/v1/trips/:rideId/complete',
          requestId,
          rideId,
          driverId,
          errorName: err?.name || 'Error',
          prismaCode: err?.code || null,
          err: err?.message,
          stack: err?.stack,
        },
        '[TRIP_COMPLETION] FAILED'
      );
      const msg = err?.message || '';
      if (msg.startsWith('RIDE_NOT_FOUND')) {
        ApiResponse.notFound(res, msg.split(': ')[1] || msg);
        return;
      }
      if (msg.startsWith('UNAUTHORIZED_DRIVER') || msg.startsWith('FORBIDDEN')) {
        ApiResponse.forbidden(res, msg.split(': ')[1] || msg);
        return;
      }
      if (
        msg.startsWith('CANNOT_COMPLETE') ||
        msg.startsWith('MISSING_DATA') ||
        msg.startsWith('INVALID_COORDINATES') ||
        msg.startsWith('INVALID_MONETARY_AMOUNT')
      ) {
        ApiResponse.badRequest(res, msg.split(': ')[1] || msg);
        return;
      }
      if (err instanceof AppError) {
        ApiResponse.error(res, err.code || 'COMPLETE_JOURNEY_ERROR', err.message, err.statusCode);
        return;
      }
      ApiResponse.serverError(res, 'Unable to complete journey');
    }
  }

  /**
   * GET /api/v1/trips/:rideId/tracking
   */
  async getTracking(req: Request, res: Response): Promise<void> {
    try {
      const userId = req.user?.sub;
      const role = req.user?.role;
      const { rideId } = req.params;

      if (!userId) {
        ApiResponse.unauthorized(res, 'Authentication required');
        return;
      }

      const tracking = await tripService.getTripTrackingState(rideId, userId, role);
      ApiResponse.success(res, tracking, 'Trip tracking state retrieved');
    } catch (err: any) {
      const msg = err.message || '';
      if (msg.startsWith('RIDE_NOT_FOUND')) {
        ApiResponse.notFound(res, msg.split(': ')[1] || msg);
        return;
      }
      if (msg.startsWith('FORBIDDEN')) {
        ApiResponse.forbidden(res, msg.split(': ')[1] || msg);
        return;
      }
      logger.error({ err }, 'Failed to get trip tracking state');
      ApiResponse.serverError(res, 'Unable to retrieve trip tracking');
    }
  }

  /**
   * GET /api/v1/trips/:rideId/receipt
   */
  async getReceipt(req: Request, res: Response): Promise<void> {
    try {
      const { rideId } = req.params;
      const receipt = await tripService.getCompletedRideReceipt(rideId, req.user?.sub, req.user?.role);
      if (!receipt) {
        ApiResponse.notFound(res, 'Receipt not found');
        return;
      }
      ApiResponse.success(res, receipt, 'Receipt retrieved successfully');
    } catch (err: any) {
      if ((err.message || '').startsWith('FORBIDDEN')) {
        ApiResponse.forbidden(res, err.message.split(': ')[1] || err.message);
        return;
      }
      logger.error({ err }, 'Failed to get receipt');
      ApiResponse.serverError(res, 'Unable to retrieve receipt');
    }
  }

  /**
   * POST /api/v1/trips/:rideId/route
   */
  async calculateRoute(req: Request, res: Response): Promise<void> {
    try {
      const userId = req.user?.sub;
      const role = req.user?.role;
      const { rideId } = req.params;
      const { startLatitude, startLongitude, endLatitude, endLongitude } = req.body || {};

      if (!userId) {
        ApiResponse.unauthorized(res, 'Authentication required');
        return;
      }

      const route = await tripService.getTripRoute(rideId, userId, role, {
        startLatitude: startLatitude !== undefined ? Number(startLatitude) : undefined,
        startLongitude: startLongitude !== undefined ? Number(startLongitude) : undefined,
        endLatitude: endLatitude !== undefined ? Number(endLatitude) : undefined,
        endLongitude: endLongitude !== undefined ? Number(endLongitude) : undefined,
      });

      ApiResponse.success(res, route, 'Road route calculated successfully');
    } catch (err: any) {
      if (err instanceof AppError) {
        ApiResponse.error(res, err.code || 'ROUTING_ERROR', err.message, err.statusCode);
        return;
      }
      logger.error({ err: err?.message }, 'Failed to calculate trip route');
      ApiResponse.serverError(res, 'Unable to calculate road route');
    }
  }

  /**
   * POST /api/v1/trips/route/calculate
   */
  async calculatePreviewRoute(req: Request, res: Response): Promise<void> {
    try {
      const { startLatitude, startLongitude, endLatitude, endLongitude, vehicleType } = req.body || {};

      if (
        startLatitude === undefined ||
        startLongitude === undefined ||
        endLatitude === undefined ||
        endLongitude === undefined
      ) {
        ApiResponse.badRequest(
          res,
          'startLatitude, startLongitude, endLatitude, and endLongitude are required'
        );
        return;
      }

      const route = await tripService.calculatePreviewRoute({
        startLatitude: Number(startLatitude),
        startLongitude: Number(startLongitude),
        endLatitude: Number(endLatitude),
        endLongitude: Number(endLongitude),
        vehicleType,
      });

      ApiResponse.success(res, route, 'Preview road route calculated successfully');
    } catch (err: any) {
      if (err instanceof AppError) {
        ApiResponse.error(res, err.code || 'ROUTING_ERROR', err.message, err.statusCode);
        return;
      }
      logger.error({ err: err?.message }, 'Failed to calculate preview route');
      ApiResponse.serverError(res, 'Unable to calculate road route');
    }
  }
}

export const tripController = new TripController();
