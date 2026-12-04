import { Router } from 'express';
import { Permission } from '../constants/roles';
import { SubscriptionController } from '../controllers/SubscriptionController';
import {
  authenticate,
  requireOrgContext,
  requirePermission,
} from '../middleware/auth';

export const subscriptionRouter = Router();

subscriptionRouter.use(authenticate, requireOrgContext);

subscriptionRouter.get(
  '/',
  requirePermission(Permission.DONOR_READ),
  SubscriptionController.list
);
subscriptionRouter.post(
  '/',
  requirePermission(Permission.DONOR_WRITE),
  SubscriptionController.create
);
subscriptionRouter.get(
  '/:subscriptionId',
  requirePermission(Permission.DONOR_READ),
  SubscriptionController.getById
);
subscriptionRouter.patch(
  '/:subscriptionId',
  requirePermission(Permission.DONOR_WRITE),
  SubscriptionController.update
);
subscriptionRouter.post(
  '/:subscriptionId/pause',
  requirePermission(Permission.DONOR_WRITE),
  SubscriptionController.pause
);
subscriptionRouter.post(
  '/:subscriptionId/resume',
  requirePermission(Permission.DONOR_WRITE),
  SubscriptionController.resume
);
subscriptionRouter.post(
  '/:subscriptionId/cancel',
  requirePermission(Permission.DONOR_WRITE),
  SubscriptionController.cancel
);
