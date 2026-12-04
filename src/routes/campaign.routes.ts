import { Router } from 'express';
import { Permission } from '../constants/roles';
import { CampaignController } from '../controllers/CampaignController';
import {
  authenticate,
  requireOrgContext,
  requirePermission,
} from '../middleware/auth';

export const campaignRouter = Router();

campaignRouter.use(authenticate, requireOrgContext);

campaignRouter.get(
  '/',
  requirePermission(Permission.ORG_PROFILE_READ),
  CampaignController.list
);
campaignRouter.post(
  '/',
  requirePermission(Permission.ORG_PROFILE_WRITE),
  CampaignController.create
);
campaignRouter.patch(
  '/:id',
  requirePermission(Permission.ORG_PROFILE_WRITE),
  CampaignController.update
);
