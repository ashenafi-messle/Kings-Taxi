import { Router, Request, Response } from 'express';
import { driverController } from './driver.controller';
import { driverDocumentController } from './driverDocument.controller';
import { driverProfileController } from './driverProfile.controller';
import { authenticateDriver } from '../../core/middleware/auth.middleware';
import { ApiResponse } from '../../core/response/apiResponse';

export const driverRouter = Router();

driverRouter.get('/status', (_req: Request, res: Response) => {
  ApiResponse.success(
    res,
    {
      module: 'drivers',
      status: 'operational',
      description: 'Driver management, verification, and availability services',
    },
    'Driver service status operational'
  );
});

// Public / Passenger discovery endpoints
driverRouter.get('/available', (req, res) => driverController.getAvailableDrivers(req, res));
driverRouter.get('/:id/public', (req, res) => driverController.getPublicDriver(req, res));

// Authenticated driver endpoints
driverRouter.get('/availability/me', authenticateDriver, (req, res) =>
  driverController.getMyAvailability(req, res)
);
driverRouter.post('/availability/online', authenticateDriver, (req, res) =>
  driverController.goOnline(req, res)
);
driverRouter.post('/availability/offline', authenticateDriver, (req, res) =>
  driverController.goOffline(req, res)
);
driverRouter.post('/me/availability', authenticateDriver, (req, res) =>
  driverController.updateAvailability(req, res)
);

// Authenticated driver profile picture management (Cloudinary signed & direct)
driverRouter.post('/me/profile-image/upload-signature', authenticateDriver, (req, res) =>
  driverProfileController.getUploadSignature(req, res)
);
driverRouter.post('/me/profile-image/upload-direct', authenticateDriver, (req, res) =>
  driverProfileController.uploadDirectProfileImage(req, res)
);
driverRouter.patch('/me/profile-image', authenticateDriver, (req, res) =>
  driverProfileController.updateProfileImage(req, res)
);
driverRouter.delete('/me/profile-image', authenticateDriver, (req, res) =>
  driverProfileController.removeProfileImage(req, res)
);

// Driver Verification Documents & Cloudinary Management endpoints
driverRouter.get('/:id/documents', (req, res) => driverDocumentController.listDocuments(req, res));
driverRouter.get('/:id/documents/upload-signature', (req, res) => driverDocumentController.getUploadSignature(req, res));
driverRouter.post('/:id/documents', (req, res) => driverDocumentController.createDocument(req, res));
driverRouter.patch('/:id/documents/:docId/status', (req, res) => driverDocumentController.reviewDocument(req, res));
driverRouter.delete('/:id/documents/:docId', (req, res) => driverDocumentController.deleteDocument(req, res));

