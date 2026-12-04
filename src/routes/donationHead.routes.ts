import { Router } from 'express';
import { Permission } from '../constants/roles';
import { DonationHeadController } from '../controllers/DonationHeadController';
import {
  authenticate,
  requireOrgContext,
  requirePermission,
} from '../middleware/auth';

export const donationHeadRouter = Router();

donationHeadRouter.use(authenticate, requireOrgContext);

donationHeadRouter.get(
  '/',
  requirePermission(Permission.ORG_PROFILE_READ),
  DonationHeadController.list
);
donationHeadRouter.post(
  '/',
  requirePermission(Permission.ORG_PROFILE_WRITE),
  DonationHeadController.create
);
donationHeadRouter.patch(
  '/:id',
  requirePermission(Permission.ORG_PROFILE_WRITE),
  DonationHeadController.update
);
