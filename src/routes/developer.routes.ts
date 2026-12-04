import { Router } from 'express';
import { OrganizationController } from '../controllers/OrganizationController';
import { authenticate, requireDeveloper } from '../middleware/auth';

export const developerRouter = Router();

developerRouter.use(authenticate, requireDeveloper);

developerRouter.post('/organizations', OrganizationController.createByDeveloper);
developerRouter.get('/organizations', OrganizationController.listByDeveloper);
developerRouter.patch('/organizations/:id/status', OrganizationController.updateStatusByDeveloper);
developerRouter.get('/telemetry', OrganizationController.getTelemetry);
