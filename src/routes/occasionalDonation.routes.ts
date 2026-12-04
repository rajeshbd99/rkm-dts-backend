import { Router } from 'express';
import { Permission } from '../constants/roles';
import { OccasionalDonationController } from '../controllers/OccasionalDonationController';
import {
  authenticate,
  requireOrgContext,
  requirePermission,
} from '../middleware/auth';

export const occasionalDonationRouter = Router();

occasionalDonationRouter.use(authenticate, requireOrgContext);

occasionalDonationRouter.get(
  '/',
  requirePermission(Permission.DONOR_READ),
  OccasionalDonationController.list
);
occasionalDonationRouter.post(
  '/',
  requirePermission(Permission.PAYMENT_WRITE),
  OccasionalDonationController.create
);
occasionalDonationRouter.get(
  '/:id',
  requirePermission(Permission.DONOR_READ),
  OccasionalDonationController.getById
);
